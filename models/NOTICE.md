# Speech model in this folder: credits and licence

The folder `models/onnx-community/whisper-base.en/` holds the speech-to-text model that Straight Face uses to
write down the spoken lines. It is not our work. It is included unchanged, so that a fresh copy of this
repository can transcribe speech without downloading anything.

## What it is and where it comes from

- **Model:** Whisper `base.en` (English speech recognition) by OpenAI.
  Code and original weights: <https://github.com/openai/whisper>.
  Paper: Radford et al., "Robust Speech Recognition via Large-Scale Weak Supervision", <https://arxiv.org/abs/2212.04356>.
- **Hugging Face edition of the weights:** <https://huggingface.co/openai/whisper-base.en>.
- **The files in this folder:** the ONNX conversion with 8-bit quantized weights, published by the
  `onnx-community` organization on Hugging Face for use with Transformers.js:
  <https://huggingface.co/onnx-community/whisper-base.en>, as downloaded from there in December 2026.
- **Changes made by this project:** none. The seven files are kept exactly as they were downloaded.
  The conversion to ONNX and the quantization were done by `onnx-community`, not by us.

| File | Bytes | SHA-256 |
|---|---|---|
| `config.json` | 2197 | `c8a0de5ed8a083565a4319db29d0c210fda35b4d6076c2d711cae53ae00f3cb1` |
| `generation_config.json` | 1556 | `3479b1f44a07e41db799e22599222fee5816738036def94a39841cb9cdbb4120` |
| `preprocessor_config.json` | 339 | `a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d` |
| `tokenizer.json` | 2405679 | `5eb60cec1e77aeeb6869a2bb5a8e01a84c3fe5d072d75369343021fe6f5310d0` |
| `tokenizer_config.json` | 282662 | `93879c3dccdd4b976f709acd85b44778873f30c275e67026f30ca1e4c975230c` |
| `onnx/encoder_model_quantized.onnx` | 23201320 | `6e8001198c490bbae018c0044f630c2915efb826bad957006ce36152d0ab2a10` |
| `onnx/decoder_model_merged_quantized.onnx` | 53692803 | `dd4761a3f7add26afda3512abff4706920404c2517e85a9f2ff090b0c0987909` |

## Licence

OpenAI releases Whisper's code and model weights under the MIT License (stated in the Whisper repository on GitHub).
The Hugging Face model card of `openai/whisper-base.en` lists the licence as Apache-2.0.
The `onnx-community` repository states no licence of its own.

Both licences allow copying and redistribution. To respect both, the MIT notice is reproduced below, and the full
text of the Apache License, Version 2.0 is in `LICENSE-APACHE-2.0.txt` next to this file.

This notice covers only the model files. The rest of this repository is covered by the `LICENSE` file at its top level.

### MIT License (OpenAI Whisper)

```
MIT License

Copyright (c) 2022 OpenAI

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Not included here

The libraries that run the model are not part of this repository. `npm install` fetches them, each with its own
licence file: Transformers.js (`@huggingface/transformers`, Apache-2.0, by Hugging Face) and ONNX Runtime
(`onnxruntime-node`, MIT, by Microsoft).
