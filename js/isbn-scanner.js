(function () {
  let decoder;

  async function loadDecoder(src) {
    if (!decoder) {
      decoder = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = () => resolve(window.ZXing);
        script.onerror = () => {
          script.remove();
          reject(new Error('Could not load the barcode reader'));
        };
        document.head.append(script);
      }).catch((error) => {
        decoder = null;
        throw error;
      });
    }
    return decoder;
  }

  function bindIsbnScanner(onISBN) {
    const dialog = document.getElementById('isbnScannerDialog');
    const video = document.getElementById('isbnCamera');
    const status = document.getElementById('isbnScannerStatus');
    const retry = document.getElementById('startIsbnCameraBtn');
    const photoInput = document.getElementById('isbnPhotoInput');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let handleISBN = onISBN;
    let stream;
    let timer;
    let revision = 0;

    function stop() {
      revision++;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
      stream = null;
      video.srcObject = null;
      video.hidden = true;
      canvas.width = 0;
      canvas.height = 0;
    }

    function isCurrent(request) {
      return dialog.open && revision === request;
    }

    function scanFrame(zxing, source, width, height, rotated) {
      const scale = Math.min(1, 1440 / Math.max(width, height));
      const w = Math.max(1, Math.round(width * scale));
      const h = Math.max(1, Math.round(height * scale));
      canvas.width = rotated ? h : w;
      canvas.height = rotated ? w : h;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      if (rotated) context.setTransform(0, 1, -1, 0, h, 0);
      context.drawImage(source, 0, 0, w, h);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const gray = new Uint8Array(pixels.length / 4);
      for (let i = 0; i < gray.length; i++) {
        const offset = i * 4;
        gray[i] = (pixels[offset] + 2 * pixels[offset + 1] + pixels[offset + 2]) >> 2;
      }
      const luminance = new zxing.RGBLuminanceSource(gray, canvas.width, canvas.height);
      const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(luminance));
      try {
        const isbn = new zxing.EAN13Reader().decode(bitmap, new Map([[zxing.DecodeHintType.TRY_HARDER, true]])).getText();
        return /^(?:978\d{10}|979[1-9]\d{9})$/.test(isbn) ? isbn : '';
      } catch (error) {
        if (error instanceof zxing.NotFoundException || error instanceof zxing.ChecksumException
          || error instanceof zxing.FormatException) return '';
        throw error;
      }
    }

    function found(isbn) {
      stop();
      dialog.close();
      handleISBN(isbn);
    }

    function cameraUnavailable() {
      stop();
      retry.hidden = !navigator.mediaDevices?.getUserMedia;
      status.textContent = 'Camera unavailable. Allow camera access, scan a photo, or enter the ISBN in the search box.';
    }

    async function startCamera() {
      stop();
      retry.hidden = true;
      if (!navigator.mediaDevices?.getUserMedia) {
        cameraUnavailable();
        return;
      }
      const request = revision;
      status.textContent = 'Starting camera…';
      try {
        const zxing = await loadDecoder(dialog.dataset.decoderSrc);
        if (!isCurrent(request)) return;
        const camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (!isCurrent(request)) {
          camera.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = camera;
        video.srcObject = stream;
        video.hidden = false;
        await video.play();
        if (!isCurrent(request)) return;
        status.textContent = 'Hold the barcode steady in good light.';
        let rotated = false;
        function checkFrame() {
          if (!isCurrent(request)) return;
          try {
            if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
              const isbn = scanFrame(zxing, video, video.videoWidth, video.videoHeight, rotated);
              if (isbn) {
                found(isbn);
                return;
              }
              rotated = !rotated;
            }
            timer = setTimeout(checkFrame, 250);
          } catch {
            cameraUnavailable();
          }
        }
        checkFrame();
      } catch {
        if (isCurrent(request)) cameraUnavailable();
      }
    }

    window.WrapUp.scanISBN = (callback = onISBN) => {
      handleISBN = callback;
      dialog.showModal();
      startCamera();
    };
    document.getElementById('scanIsbnBtn').addEventListener('click', () => window.WrapUp.scanISBN());
    retry.addEventListener('click', startCamera);
    document.getElementById('scanIsbnPhotoBtn').addEventListener('click', () => photoInput.click());
    photoInput.addEventListener('change', async () => {
      const file = photoInput.files[0];
      photoInput.value = '';
      if (!file || !dialog.open) return;
      stop();
      retry.hidden = !navigator.mediaDevices?.getUserMedia;
      const request = revision;
      const url = URL.createObjectURL(file);
      status.textContent = 'Checking photo for an ISBN…';
      try {
        const image = new Image();
        image.src = url;
        const [zxing] = await Promise.all([loadDecoder(dialog.dataset.decoderSrc), image.decode()]);
        if (!isCurrent(request)) return;
        const isbn = scanFrame(zxing, image, image.naturalWidth, image.naturalHeight, false)
          || scanFrame(zxing, image, image.naturalWidth, image.naturalHeight, true);
        if (isbn) found(isbn);
        else status.textContent = 'No book ISBN found. Try a sharp photo showing the entire main barcode.';
      } catch {
        if (isCurrent(request)) status.textContent = 'Could not scan this photo. Try another photo or enter the ISBN in the search box.';
      } finally {
        URL.revokeObjectURL(url);
      }
    });
    document.getElementById('closeIsbnScannerBtn').addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { if (!dialog.open) stop(); });
    window.addEventListener('pagehide', () => { if (dialog.open) dialog.close(); stop(); });
  }

  window.WrapUp.bindIsbnScanner = bindIsbnScanner;
})();
