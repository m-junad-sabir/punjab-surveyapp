export async function openPreferredCamera(
  mediaDevices: Pick<MediaDevices, 'getUserMedia'>,
): Promise<MediaStream> {
  try {
    return await mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
    });
  } catch (error) {
    const errorName = error && typeof error === 'object' && 'name' in error
      ? error.name
      : undefined;
    if (errorName !== 'OverconstrainedError' && errorName !== 'NotFoundError') {
      throw error;
    }

    return mediaDevices.getUserMedia({ audio: false, video: true });
  }
}
