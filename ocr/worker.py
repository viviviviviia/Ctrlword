"""Bundled offline OCR worker. Private stdin/stdout JSON, no network server."""
import sys, json, base64, pathlib, time, contextlib
import cv2
import numpy as np
from rapidocr import RapidOCR, ModelType

def main():
    model_dir = pathlib.Path(__file__).resolve().parent.parent / 'models'
    if getattr(sys, 'frozen', False):
        model_dir = pathlib.Path(sys._MEIPASS) / 'rapidocr' / 'models'
    else:
        import rapidocr
        model_dir = pathlib.Path(rapidocr.__file__).parent / 'models'
    det = model_dir/'PP-OCRv6_det_tiny.onnx'
    rec = model_dir/'PP-OCRv6_rec_tiny.onnx'
    # Explicit existing paths: production must never auto-download models.
    if not det.is_file() or not rec.is_file():
        raise RuntimeError('Bundled OCR models missing')
    with contextlib.redirect_stdout(sys.stderr):
        engine = RapidOCR(params={'Global.log_level':'error', 'Global.use_cls':False,
            'Det.model_type':ModelType.TINY, 'Rec.model_type':ModelType.TINY,
            'Det.model_path':str(det), 'Rec.model_path':str(rec),
            'Det.limit_side_len':1600, 'Det.limit_type':'max',
            'EngineConfig.onnxruntime.intra_op_num_threads':2,
            'EngineConfig.onnxruntime.inter_op_num_threads':1})
        warm = np.full((70,320,3),255,dtype=np.uint8)
        cv2.putText(warm,'Ctrlword',(10,45),cv2.FONT_HERSHEY_SIMPLEX,1, (0,0,0),2)
        engine(warm,return_word_box=True)
    for line in sys.stdin:
        try:
            item=json.loads(line)
            if item.get('warmup'):
                print(json.dumps({'words':[]}),flush=True); continue
            data=base64.b64decode(item['image'],validate=True)
            if len(data)>12_000_000: raise ValueError('Image too large')
            img=cv2.imdecode(np.frombuffer(data,np.uint8),cv2.IMREAD_COLOR)
            if img is None: raise ValueError('Invalid image')
            # Magnify small glyphs, preserving original-coordinate word boxes.
            scale=2 if img.shape[0]<200 else 1
            if scale>1: img=cv2.resize(img,None,fx=scale,fy=scale,interpolation=cv2.INTER_CUBIC)
            # Dark-page OCR: invert only a predominantly dark local frame.
            if float(np.median(cv2.cvtColor(img,cv2.COLOR_BGR2GRAY)))<90: img=255-img
            started=time.perf_counter()
            with contextlib.redirect_stdout(sys.stderr):
                result=engine(img,return_word_box=True)
            words=[]
            for row, group in enumerate(result.word_results or []):
                for text, confidence, box in group or []:
                    box=np.array(box)/scale
                    left,top=box.min(axis=0);right,bottom=box.max(axis=0)
                    words.append({'text':text,'confidence':float(confidence),'line':row,
                        'rect':{'x':int(left),'y':int(top),'width':max(1,int(np.ceil(right-left))),'height':max(1,int(np.ceil(bottom-top)))}})
            print(json.dumps({'words':words,'elapsedMs':round((time.perf_counter()-started)*1000)},ensure_ascii=True),flush=True)
        except Exception:
            # No screenshot, text, path, or credentials in diagnostic errors.
            print(json.dumps({'error':'Local OCR failed'}),flush=True)

if __name__=='__main__': main()
