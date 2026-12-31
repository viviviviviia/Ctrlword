//! One original viewport, kept in memory for the active lookup only.
use super::{Point, Rect};
#[derive(Clone)]
pub struct ArticleFrame {
    pub id: u64,
    pub point: Point,
    pub rect: Rect,
    pub png: Vec<u8>,
}
#[derive(Default)]
pub struct ArticleFrames {
    frame: Option<ArticleFrame>,
}
impl ArticleFrames {
    pub fn save(&mut self, frame: ArticleFrame) {
        self.frame = Some(frame);
    }
    pub fn get(&self, id: u64) -> Option<ArticleFrame> {
        self.frame.as_ref().filter(|frame| frame.id == id).cloned()
    }
    pub fn clear(&mut self) {
        self.frame = None;
    }
}
pub fn crop(
    image: &screenshots::Image,
    left: u32,
    top: u32,
    width: u32,
    height: u32,
) -> Result<screenshots::Image, String> {
    if width == 0
        || height == 0
        || left
            .checked_add(width)
            .filter(|r| *r <= image.width())
            .is_none()
        || top
            .checked_add(height)
            .filter(|b| *b <= image.height())
            .is_none()
    {
        return Err("Invalid word crop".into());
    }
    let mut rgba = Vec::with_capacity(width as usize * height as usize * 4);
    for y in top..top + height {
        let start = (y as usize * image.width() as usize + left as usize) * 4;
        rgba.extend_from_slice(&image.rgba()[start..start + width as usize * 4]);
    }
    Ok(screenshots::Image::new(width, height, rgba))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn context_is_generation_scoped_and_cleared_on_close() {
        let mut frames = ArticleFrames::default();
        frames.save(ArticleFrame {
            id: 1,
            point: Default::default(),
            rect: Default::default(),
            png: vec![1],
        });
        assert!(frames.get(2).is_none());
        assert_eq!(frames.get(1).unwrap().png, vec![1]);
        frames.save(ArticleFrame {
            id: 2,
            point: Default::default(),
            rect: Default::default(),
            png: vec![2],
        });
        assert!(frames.get(1).is_none());
        frames.clear();
        assert!(frames.get(2).is_none());
    }
    #[test]
    fn word_crop_uses_exact_original_pixels_and_rejects_out_of_bounds() {
        let image = screenshots::Image::new(3, 2, (0..24).collect());
        let cut = crop(&image, 1, 0, 2, 2).unwrap();
        assert_eq!(
            cut.rgba(),
            &vec![4, 5, 6, 7, 8, 9, 10, 11, 16, 17, 18, 19, 20, 21, 22, 23]
        );
        assert!(crop(&image, 2, 0, 2, 1).is_err());
        assert!(crop(&image, u32::MAX, 0, 2, 1).is_err());
    }
}
