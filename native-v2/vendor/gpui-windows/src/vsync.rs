use std::{
    sync::{LazyLock, mpsc},
    time::{Duration, Instant},
};

use anyhow::{Context, Result};
use gpui::FrameRequestSource;
use gpui_util::ResultExt;
use windows::Win32::{
    Foundation::HWND,
    Graphics::Dwm::{DWM_TIMING_INFO, DwmFlush, DwmGetCompositionTimingInfo},
    System::Performance::QueryPerformanceFrequency,
};

static QPC_TICKS_PER_SECOND: LazyLock<u64> = LazyLock::new(|| {
    let mut frequency = 0;
    // On systems that run Windows XP or later, the function will always succeed and
    // will thus never return zero.
    unsafe { QueryPerformanceFrequency(&mut frequency).unwrap() };
    frequency as u64
});

const VSYNC_INTERVAL_THRESHOLD: Duration = Duration::from_millis(1);
const DEFAULT_VSYNC_INTERVAL: Duration = Duration::from_micros(16_666); // ~60Hz

pub(crate) struct VSyncProvider {
    interval: Duration,
    f: Box<dyn Fn() -> bool>,
}

impl VSyncProvider {
    pub(crate) fn new() -> Self {
        let interval = get_dwm_interval()
            .context("Failed to get DWM interval")
            .log_err()
            .unwrap_or(DEFAULT_VSYNC_INTERVAL);
        // crundi patch (w): DwmFlush returns at DWM's next composition, and DWM
        // composes only when something on the desktop changes. Called right on
        // this thread it could wait until the next input: a window that became
        // dirty from a timer (a throttled animation, a socket's update) got no
        // WM_PAINT until then (card 69a19e4d, "spinners don't turn"). It runs
        // on a helper thread instead, and this one waits for it at most two
        // intervals: a tick comes at least that often, as when DWM is busy.
        // An idle tick still draws nothing (no frame demand, no frame).
        let f = flush_with_timeout(interval * 2);
        Self { interval, f }
    }

    pub(crate) fn wait_for_vsync(&self) -> FrameRequestSource {
        let vsync_start = Instant::now();
        let wait_succeeded = (self.f)();
        let elapsed = vsync_start.elapsed();
        // DwmFlush and DCompositionWaitForCompositorClock returns very early
        // instead of waiting until vblank when the monitor goes to sleep or is
        // unplugged (nothing to present due to desktop occlusion). We use 1ms as
        // a threshold for the duration of the wait functions and fallback to
        // Sleep() if it returns before that. This could happen during normal
        // operation for the first call after the vsync thread becomes non-idle,
        // but it shouldn't happen often.
        if !wait_succeeded || elapsed < VSYNC_INTERVAL_THRESHOLD {
            log::trace!("VSyncProvider::wait_for_vsync() took less time than expected");
            // crundi patch (w): a wait that timed out has already waited.
            std::thread::sleep(self.interval.saturating_sub(elapsed));
            FrameRequestSource::LocalSchedule
        } else {
            FrameRequestSource::NativeCallback
        }
    }
}

/// crundi patch (w): DwmFlush on its own thread, which signals each return;
/// the returned wait takes the next signal or gives up after `timeout`
/// (false, as a failed wait). The helper ends at its first signal after the
/// provider (and with it the receiver) is gone.
fn flush_with_timeout(timeout: Duration) -> Box<dyn Fn() -> bool> {
    wait_for_signal(
        move || {
            let start = Instant::now();
            let ok = unsafe { DwmFlush().is_ok() };
            // DwmFlush returns at once while the monitor sleeps: don't spin.
            if !ok || start.elapsed() < VSYNC_INTERVAL_THRESHOLD {
                std::thread::sleep(timeout / 2);
            }
            ok
        },
        timeout,
    )
}

/// The waiting half of `flush_with_timeout`, with any blocking `flush`.
fn wait_for_signal(
    flush: impl Fn() -> bool + Send + 'static,
    timeout: Duration,
) -> Box<dyn Fn() -> bool> {
    let (tx, rx) = mpsc::sync_channel::<bool>(1);
    let spawned = std::thread::Builder::new()
        .name("DwmFlush".to_owned())
        .spawn(move || {
            loop {
                match tx.try_send(flush()) {
                    Ok(()) | Err(mpsc::TrySendError::Full(_)) => {}
                    Err(mpsc::TrySendError::Disconnected(_)) => break,
                }
            }
        });
    if spawned.is_err() {
        log::error!("no DwmFlush thread: vsync falls back to sleeping");
        return Box::new(|| false);
    }
    Box::new(move || {
        // A signal left from before the last tick is stale: drop it, then
        // wait for the next one.
        while rx.try_recv().is_ok() {}
        match rx.recv_timeout(timeout) {
            Ok(ok) => ok,
            Err(_) => false,
        }
    })
}

fn get_dwm_interval() -> Result<Duration> {
    let mut timing_info = DWM_TIMING_INFO {
        cbSize: std::mem::size_of::<DWM_TIMING_INFO>() as u32,
        ..Default::default()
    };
    unsafe { DwmGetCompositionTimingInfo(HWND::default(), &mut timing_info) }?;
    let interval = retrieve_duration(timing_info.qpcRefreshPeriod, *QPC_TICKS_PER_SECOND);
    // Check for interval values that are impossibly low. A 29 microsecond
    // interval was seen (from a qpcRefreshPeriod of 60).
    if interval < VSYNC_INTERVAL_THRESHOLD {
        Ok(retrieve_duration(
            timing_info.rateRefresh.uiDenominator as u64,
            timing_info.rateRefresh.uiNumerator as u64,
        ))
    } else {
        Ok(interval)
    }
}

#[inline]
fn retrieve_duration(counts: u64, ticks_per_second: u64) -> Duration {
    let ticks_per_microsecond = ticks_per_second / 1_000_000;
    Duration::from_micros(counts / ticks_per_microsecond)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn successful_compositor_wait_reports_native_callback() {
        let provider = VSyncProvider {
            interval: Duration::ZERO,
            f: Box::new(|| {
                std::thread::sleep(VSYNC_INTERVAL_THRESHOLD * 2);
                true
            }),
        };

        assert_eq!(
            provider.wait_for_vsync(),
            FrameRequestSource::NativeCallback
        );
    }

    // crundi patch (w): a compositor wait that never returns (DWM idle) still
    // gives a tick within the timeout, and a tick each time after it.
    #[test]
    fn a_stalled_compositor_wait_still_ticks() {
        let interval = Duration::from_millis(16);
        let provider = VSyncProvider {
            interval,
            f: wait_for_signal(
                || {
                    std::thread::sleep(Duration::from_secs(3600));
                    true
                },
                interval * 2,
            ),
        };
        let start = Instant::now();
        for _ in 0..3 {
            assert_eq!(provider.wait_for_vsync(), FrameRequestSource::LocalSchedule);
        }
        let took = start.elapsed();
        assert!(took >= interval * 5, "{took:?}");
        assert!(took < Duration::from_millis(500), "{took:?}");
    }

    // crundi patch (w): a compositor that composes still paces the ticks.
    #[test]
    fn a_composing_compositor_paces_the_ticks() {
        let interval = Duration::from_millis(16);
        let provider = VSyncProvider {
            interval,
            f: wait_for_signal(
                move || {
                    std::thread::sleep(interval / 2);
                    true
                },
                interval * 2,
            ),
        };
        assert_eq!(provider.wait_for_vsync(), FrameRequestSource::NativeCallback);
    }

    #[test]
    fn failed_compositor_wait_reports_local_schedule_even_after_threshold() {
        let provider = VSyncProvider {
            interval: Duration::ZERO,
            f: Box::new(|| {
                std::thread::sleep(VSYNC_INTERVAL_THRESHOLD * 2);
                false
            }),
        };

        assert_eq!(provider.wait_for_vsync(), FrameRequestSource::LocalSchedule);
    }
}
