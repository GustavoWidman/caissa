# Maia 3

`maia3-5m.onnx` is the 5M-parameter Maia 3 model by the Computational Social Science Lab at the
University of Toronto, from the paper
[Chessformer: A Unified Architecture for Chess Modeling](https://openreview.net/forum?id=2ltBRzEHyd)
(Monroe, Eilender, Chalmers, Tang and Anderson, ICLR 2026).

| Part           | Source                                                                                               | License                                                |
| -------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Model and code | [github.com/CSSLab/maia3](https://github.com/CSSLab/maia3)                                           | [AGPL-3.0](https://www.gnu.org/licenses/agpl-3.0.html) |
| Weights        | [huggingface.co/UofTCSSLab/Maia3-5M](https://huggingface.co/UofTCSSLab/Maia3-5M)                     | AGPL-3.0, with the code                                |
| ONNX export    | [`scripts/maia-export.py`](https://github.com/GustavoWidman/caissa/blob/main/scripts/maia-export.py) | AGPL-3.0                                               |

The file is the official checkpoint converted to ONNX with its weights stored as float16. The
export script rebuilds it byte for byte from the checkpoint and checks it against the PyTorch
model.

caissa is GPL-3.0-or-later. Section 13 of the GPL-3.0 and of the AGPL-3.0 allows a work under
one to be combined with a work under the other; the Maia parts stay under the AGPL-3.0, whose
section 13 asks that anyone who plays against it over a network be offered its source. The
complete source of the site, this model included, is at
[github.com/GustavoWidman/caissa](https://github.com/GustavoWidman/caissa).

`ort-wasm-simd-threaded.mjs` and `ort-wasm-simd-threaded.wasm` are
[ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT), copied from `node_modules`
by `scripts/vendor.ts`.
