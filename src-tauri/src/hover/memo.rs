//! Short-lived, exact-pixel OCR memo. No disk persistence or hash collisions.
use super::OcrWord;
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};
#[derive(Default)]
pub struct OcrMemo {
    entries: VecDeque<(Vec<u8>, Vec<OcrWord>, Instant)>,
}
impl OcrMemo {
    pub fn get(&mut self, png: &[u8], now: Instant) -> Option<Vec<OcrWord>> {
        self.entries
            .retain(|entry| now.saturating_duration_since(entry.2) < Duration::from_secs(60));
        self.entries
            .iter()
            .find(|entry| entry.0 == png)
            .map(|entry| entry.1.clone())
    }
    pub fn remember(&mut self, png: &[u8], words: &[OcrWord], now: Instant) {
        if png.len() > 2_000_000 || words.is_empty() {
            return;
        }
        self.entries.retain(|entry| entry.0 != png);
        self.entries.push_front((png.to_vec(), words.to_vec(), now));
        self.entries.truncate(4);
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn words() -> Vec<OcrWord> {
        vec![OcrWord {
            text: "record".into(),
            rect: Default::default(),
            line: 0,
            confidence: Some(0.99),
        }]
    }
    #[test]
    fn changed_pixels_and_expired_frames_never_reuse_results() {
        let now = Instant::now();
        let mut memo = OcrMemo::default();
        memo.remember(b"frame1", &words(), now);
        assert_eq!(memo.get(b"frame1", now).unwrap()[0].text, "record");
        assert!(memo.get(b"frame2", now).is_none());
        assert!(memo.get(b"frame1", now + Duration::from_secs(60)).is_none());
    }
    #[test]
    fn memo_has_a_fixed_budget_and_does_not_store_empty_or_oversized_results() {
        let now = Instant::now();
        let mut memo = OcrMemo::default();
        for id in 0..5 {
            memo.remember(&[id], &words(), now);
        }
        assert!(memo.get(&[0], now).is_none());
        assert!(memo.get(&[4], now).is_some());
        memo.remember(b"blank", &[], now);
        assert!(memo.get(b"blank", now).is_none());
        memo.remember(&vec![9; 2_000_001], &words(), now);
        assert_eq!(memo.entries.len(), 4);
    }
}
