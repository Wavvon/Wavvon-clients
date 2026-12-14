use anyhow::{Context, Result};
use cpal::traits::{DeviceTrait, StreamTrait};
use cpal::Sample;
use ringbuf::traits::Producer;

use crate::devices::find_input_device;

/// Capture in the device's sample type `T`, downmixed to mono f32.
fn build_capture<T>(
    device: &cpal::Device,
    config: &cpal::StreamConfig,
    channels: u16,
    mut producer: ringbuf::HeapProd<f32>,
) -> Result<cpal::Stream, cpal::BuildStreamError>
where
    T: cpal::SizedSample,
    f32: cpal::FromSample<T>,
{
    device.build_input_stream(
        config,
        move |data: &[T], _: &cpal::InputCallbackInfo| {
            for frame in data.chunks(channels.max(1) as usize) {
                let sum: f32 = frame.iter().map(|s| f32::from_sample(*s)).sum();
                let _ = producer.try_push(sum / frame.len() as f32);
            }
        },
        |err| {
            tracing::error!("Audio capture error: {err}");
        },
        None,
    )
}

pub struct AudioCapture {
    // Held, never read: a cpal stream stops the moment its handle is
    // dropped, so this field *is* the capture, not a record of it. The lint
    // has no way to see that and is wrong here — the only dead-code allow in
    // this workspace that survived Wavvon-clients#65.
    #[allow(dead_code)]
    stream: cpal::Stream,
    pub actual_sample_rate: u32,
    pub actual_channels: u16,
}

impl AudioCapture {
    pub fn start(producer: ringbuf::HeapProd<f32>) -> Result<Self> {
        Self::start_with_device(producer, None)
    }

    pub fn start_with_device(
        producer: ringbuf::HeapProd<f32>,
        device_name: Option<&str>,
    ) -> Result<Self> {
        let device = find_input_device(device_name)?;

        tracing::info!("Input device: {}", device.name().unwrap_or_default());

        let default_config = device
            .default_input_config()
            .context("No default input config")?;

        tracing::info!(
            "Input config: {} Hz, {} ch, {:?}",
            default_config.sample_rate().0,
            default_config.channels(),
            default_config.sample_format()
        );

        let sample_rate = default_config.sample_rate().0;
        let channels = default_config.channels();

        let config = cpal::StreamConfig {
            channels,
            sample_rate: default_config.sample_rate(),
            buffer_size: cpal::BufferSize::Default,
        };

        // The callback takes the device's own sample format: a stream built as
        // f32 on a device whose shared-mode format is 16-bit is refused by the
        // driver, and voice never starts.
        let stream = match default_config.sample_format() {
            cpal::SampleFormat::F32 => build_capture::<f32>(&device, &config, channels, producer),
            cpal::SampleFormat::I16 => build_capture::<i16>(&device, &config, channels, producer),
            cpal::SampleFormat::U16 => build_capture::<u16>(&device, &config, channels, producer),
            cpal::SampleFormat::I32 => build_capture::<i32>(&device, &config, channels, producer),
            other => anyhow::bail!("Unsupported input sample format {other:?}"),
        }
        .context("Failed to build input stream")?;

        stream.play().context("Failed to start capture")?;
        tracing::info!("Audio capture started");

        Ok(Self {
            stream,
            actual_sample_rate: sample_rate,
            actual_channels: channels,
        })
    }
}
