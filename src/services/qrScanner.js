async function createReader() {
  const { BrowserQRCodeReader } = await import('@zxing/browser');
  return new BrowserQRCodeReader();
}

export function cameraErrorMessage(error) {
  const messages = {
    NotAllowedError: 'No se permitió usar la cámara. Habilitá el permiso del navegador o leé una imagen.',
    SecurityError: 'El navegador bloqueó la cámara. Usá HTTPS o localhost y revisá los permisos.',
    NotFoundError: 'No se encontró una cámara. Podés leer una imagen o ingresar el código.',
    NotReadableError: 'No se puede abrir la cámara. Cerrá otras aplicaciones que la estén usando.',
    OverconstrainedError: 'La cámara no admite la configuración solicitada.'
  };
  return messages[error?.name] || 'No se pudo iniciar la cámara. Podés leer una imagen o ingresar el código.';
}

export function createQrScanner({ readerFactory = createReader, mediaDevices = () => globalThis.navigator?.mediaDevices, secureContext = () => globalThis.isSecureContext } = {}) {
  let version = 0;
  let stream;
  let controls;
  let preview;

  function stop() {
    version++;
    try { controls?.stop(); } finally {
      controls = undefined;
      stream?.getTracks().forEach(track => track.stop());
      if (preview) {
        preview.pause?.();
        preview.srcObject = null;
      }
      stream = undefined;
      preview = undefined;
    }
  }

  async function startCamera(video, onRead) {
    stop();
    const current = version;
    if (!secureContext()) throw new Error('La cámara requiere HTTPS o localhost. Podés leer una imagen o ingresar el código.');
    const devices = mediaDevices();
    if (!devices?.getUserMedia) throw new Error('Este navegador no ofrece acceso a la cámara. Usá una imagen o el código manual.');
    try {
      const acquired = await devices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' } } });
      if (current !== version) {
        acquired.getTracks().forEach(track => track.stop());
        return;
      }
      stream = acquired;
      preview = video;
      const reader = await readerFactory();
      if (current !== version) return;
      video.srcObject = stream;
      await video.play();
      if (current !== version) return;
      const started = reader.scan(video, result => {
        if (!result || current !== version) return;
        const text = result.getText();
        stop();
        onRead(text);
      });
      if (current !== version) started.stop();
      else controls = started;
    } catch (error) {
      if (current !== version) return;
      stop();
      throw new Error(cameraErrorMessage(error));
    }
  }

  async function readImage(file) {
    stop();
    const current = version;
    if (!file || !/^image\//.test(file.type) || file.size > 10 * 1024 * 1024) {
      throw new Error('Elegí una imagen de hasta 10 MB que contenga un QR.');
    }
    const url = URL.createObjectURL(file);
    try {
      const reader = await readerFactory();
      if (current !== version) return null;
      const result = await reader.decodeFromImageUrl(url);
      return current === version ? result.getText() : null;
    } catch {
      if (current !== version) return null;
      throw new Error('No se encontró un QR legible en la imagen. Probá otra imagen o ingresá el código.');
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  return { startCamera, readImage, stop };
}
