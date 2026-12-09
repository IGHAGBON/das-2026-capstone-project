import { checkIn } from '../api.js';
import { el } from '../ui.js';

const form = document.querySelector('#checkin-form');
const eventIdInput = document.querySelector('#event-id');
const codeInput = document.querySelector('#ticket-code');
const message = document.querySelector('#checkin-message');
const submitButton = document.querySelector('#checkin-submit');
const scanButton = document.querySelector('#scan-button');
const video = document.querySelector('#scanner-video');

eventIdInput.value = new URLSearchParams(window.location.search).get('eventId') ?? '';
let cameraStream;
let scanning = false;

function showMessage(text, isError = false) {
  message.textContent = text;
  message.classList.toggle('error-message', isError);
}

function stopCamera() {
  scanning = false;
  if (cameraStream) {
    for (const track of cameraStream.getTracks()) track.stop();
    cameraStream = undefined;
  }
  video.srcObject = null;
  video.hidden = true;
  scanButton.disabled = false;
}

async function scanWithCamera() {
  if (!navigator.mediaDevices?.getUserMedia || !('BarcodeDetector' in window)) {
    showMessage('Camera scanning is not supported here. Paste the ticket code instead.', true);
    return;
  }

  scanButton.disabled = true;
  showMessage('Starting camera…');
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    video.srcObject = cameraStream;
    video.hidden = false;
    await video.play();
    scanning = true;
    showMessage('Point the camera at a ticket QR code.');

    while (scanning) {
      const [barcode] = await detector.detect(video);
      if (barcode?.rawValue) {
        codeInput.value = barcode.rawValue;
        stopCamera();
        showMessage('QR code captured. Select Check in to validate it.');
        return;
      }
      await new Promise((resolve) => window.setTimeout(resolve, 200));
    }
  } catch (error) {
    stopCamera();
    console.error('Ticket QR scanning failed:', error);
    showMessage('Camera access or scanning failed. Paste the ticket code instead.', true);
  }
}

scanButton.addEventListener('click', scanWithCamera);
window.addEventListener('pagehide', stopCamera);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  showMessage('Checking ticket…');
  try {
    const result = await checkIn(codeInput.value.trim(), eventIdInput.value.trim());
    showMessage(`Ticket checked in at ${new Date(result.checkedInAt).toLocaleString()}.`);
    codeInput.value = '';
  } catch (error) {
    const firstUse = error.code === 'DUPLICATE' && error.firstUsedAt
      ? ` First used at ${new Date(error.firstUsedAt).toLocaleString()}.`
      : '';
    showMessage(`${error.message}${firstUse}`, true);
  } finally {
    submitButton.disabled = false;
  }
});
