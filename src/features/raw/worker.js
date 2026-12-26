import { compute } from './compute.js';

// One worker per run. No workspace, endpoint, patient ID or model credential.
self.onmessage = async ({ data }) => {
  try {
    self.postMessage({ result: await compute(data) });
  } catch (error) {
    // Discard native file errors which can include paths.
    const msg =
      error?.constructor === Error && error.message.includes(' / ')
        ? error.message
        : '文件无法解析，请检查格式和参数 / Could not read input. Check the format and parameters.';
    self.postMessage({ error: msg });
  }
};
