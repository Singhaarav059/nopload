Local speech recognition assets

The audio and video trimmers load this directory on demand. The browser
decodes the input locally and runs inference in transcribe.js.

Transformers.js and ONNX Runtime Web files come from the dist directory of
@huggingface/transformers 3.8.1. See transformers-LICENSE.txt,
onnx-LICENSE.txt and ThirdPartyNotices.txt.

Whisper Tiny multilingual, quantized ONNX
https://huggingface.co/onnx-community/whisper-tiny/tree/ff4177021cc41f7db950912b73ea4fdf7d01d8e7
See whisper-LICENSE.txt. Keep the tokenizer and model configurations with
the matching weights. Split decoder_model_merged_quantized.onnx using
split -b 16000000 decoder_model_merged_quantized.onnx decoder.
The worker concatenates decoder.aa and decoder.ab in that order.

SHA-256 of the joined decoder
25e807a962b6349356d0ea5d0dfe530b7e5bf0e2a484aeca0359d03143faddd3  -
bd18ee4a9d493b9cfc98c0aba763db18ad7e7cb84ff94cdef7da214551df37f8  whisper/onnx/decoder.aa
c75cf63199bdc0a2af14b62f8f99b223de27847e2301366e7b6354ad82855d8c  whisper/onnx/decoder.ab
2af4a414ca47aa30f61246017e5fe82b0a8d229281d1255ba666a2a7f6b84d19  whisper/onnx/encoder_model_quantized.onnx
aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa  transformers.min.js
08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9  ort-wasm-simd-threaded.jsep.mjs
c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39  ort-wasm-simd-threaded.jsep.wasm
