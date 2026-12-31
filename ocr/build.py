"""Reproducible local worker packaging; run from the repository root."""
import pathlib, subprocess, sys, importlib.metadata, shutil, hashlib, json
from rapidocr import RapidOCR, ModelType
import numpy as np
import cv2

root=pathlib.Path(__file__).resolve().parents[1]
engine=RapidOCR(params={'Det.model_type':ModelType.TINY,'Rec.model_type':ModelType.TINY,
    'Global.use_cls':False,'Det.limit_type':'max','Det.limit_side_len':960})
warm=np.full((60,240,3),255,np.uint8);cv2.putText(warm,'Ctrlword',(5,40),cv2.FONT_HERSHEY_SIMPLEX,1,(0,0,0),2)
engine(warm)
subprocess.run([sys.executable,'-m','PyInstaller','--noconfirm','--onedir','--name','ctrlword-ocr',
    '--collect-data','rapidocr','--copy-metadata','rapidocr','--collect-all','onnxruntime',
    '--distpath',str(root/'src-tauri/ocr'),'--workpath',str(root/'ocr/build'),
    '--specpath',str(root/'ocr'),str(root/'ocr/worker.py')],check=True)
out=root/'src-tauri/ocr/ctrlword-ocr'
licenses=out/'licenses';licenses.mkdir(exist_ok=True)
shutil.copytree(root/'ocr/licenses', licenses, dirs_exist_ok=True)
for dist in importlib.metadata.distributions():
    for item in dist.files or []:
        if any(x in item.name.lower() for x in ['license','copying','notice']) and '.dist-info' in str(item):
            source=pathlib.Path(dist.locate_file(item))
            if source.is_file():
                target=licenses/dist.metadata['Name']/str(item).split('.dist-info/',1)[-1]
                target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(source,target)
hashes={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in (out/'_internal/rapidocr/models').glob('*.onnx')}
(out/'model-hashes.json').write_text(json.dumps(hashes,indent=2),encoding='utf-8')
print('Worker packaged:',out)
