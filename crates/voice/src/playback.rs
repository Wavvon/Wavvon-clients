use anyhow::{Context, Result};
use cpal::traits::{DeviceTrait, StreamTrait};
use ringbuf::traits::Consumer;

use std::sync::{Arc, Mutex};

use crate::devices::find_output_device;
use crate::soundboard::{next_monitor_sample, ActiveClip};

/// Play mono f32 from `consumer` (plus the monitored soundboard clip) on every
/// channel, converted to the device's sample type `T`.
fn build_playback<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    channels: u16,
    mut consumer: ringbuf::HeapCons<f32>,
    clip: Arc<Mutex<Option<ActiveClip>>>,
) -> Result<cpal::Stream, cpal::BuildStreamError>
where
    T: cpal::SizedSample + cpal::FromSample<f32>,
{
    device.build_output_stream(
        config,
        move |data: &mut [T], _: &cpal::OutputCallbackInfo| {
            // Never block the audio thread: if the send task holds the clip
            // this instant, this buffer goes without it.
            let mut clip = clip.try_lock().ok();
            for frame in data.chunks_mut(channels.max(1) as usize) {
                let s = consumer.try_pop().unwrap_or(0.0);
                let s = match clip.as_mut().and_then(|g| g.as_mut()) {
                    Some(c) => (s + next_monitor_sample(c)).clamp(-1.0, 1.0),
                    None => s,
                };
                let sample = T::from_sample(s);
                for ch in frame.iter_mut() {
                    *ch = sample;
                }
            }
        },
        |err| {
            tracing::error!("Audio playback error: {err}");
        },
        None,
    )
}

pub struct AudioPlayback {
    // Held, never read: a cpal stream stops the moment its handle is
    // dropped, so this field *is* the playback, not a record of it. The lint
    // has no way to see that and is wrong here — the only dead-code allow in
    // this workspace that survived Wavvon-clients#65.
    #[allow(dead_code)]
    stream: cpal::Stream,
    pub actual_sample_rate: u32,
    pub actual_channels: u16,
}

impl AudioPlayback {
    pub fn start_with_device(
        consumer: ringbuf::HeapCons<f32>,
        device_name: Option<&str>,
        // The soundboard clip being sent, mixed in so the sender hears it too.
        clip: Arc<Mutex<Option<ActiveClip>>>,
    ) -> Result<Self> {
        let device = find_output_device(device_name)?;

        tracing::info!("Output device: {}", device.name().unwrap_or_default());

        let default_config = device
            .default_output_config()
            .context("No default output config")?;

        tracing::info!(
            "Output config: {} Hz, {} ch, {:?}",
            default_config.sample_rate().0,
            default_config.channels(),
            default_config.sample_format()
        );

        let channels = default_config.channels();

        let config = cpal::StreamConfig {
            channels,
            sample_rate: default_config.sample_rate(),
            buffer_size: cpal::BufferSize::Default,
        };

        // Same reason as capture: the stream speaks the device's sample format.
        let stream = match default_config.sample_format() {
            cpal::SampleFormat::F32 => {
                build_playback::<f32>(&device, &config, channels, consumer, clip)
            }
            cpal::SampleFormat::I16 => {
                build_playback::<i16>(&device, &config, channels, consumer, clip)
            }
            cpal::SampleFormat::U16 => {
                build_playback::<u16>(&device, &config, channels, consumer, clip)
            }
            cpal::SampleFormat::I32 => {
                build_playback::<i32>(&device, &config, channels, consumer, clip)
            }
            other => anyhow::bail!("Unsupported output sample format {other:?}"),
        }
        .context("Failed to build output stream")?;

        stream.play().context("Failed to start playback")?;
        tracing::info!("Audio playback started");

        Ok(Self {
            stream,
            actual_sample_rate: default_config.sample_rate().0,
            actual_channels: channels,
        })
    }
}
