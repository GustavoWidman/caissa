"""
Rebuilds static/maia/maia3-5m.onnx from the official Maia 3 5M checkpoint.

The official code (github.com/CSSLab/maia3, AGPL-3.0) defines the model; the weights come from
huggingface.co/UofTCSSLab/Maia3-5M. The export takes the real eight-position history as an
input, decomposes RMSNorm into ops opset 17 has, and stores the weights as float16 with a cast
back to float32 at load, so it downloads at half the size and computes exactly as float32.
It then checks the file against the PyTorch model on random positions.

    git clone https://github.com/CSSLab/maia3 /tmp/maia3
    uv venv /tmp/maia3-venv && uv pip install -p /tmp/maia3-venv torch onnx onnxruntime python-chess numpy huggingface-hub
    /tmp/maia3-venv/bin/python scripts/maia-export.py /tmp/maia3

Checkpoint sha256: ba14208b2992d85502f5fb501934abf6aaaeb355e9f3fdf90e326911f562524f
Output sha256:     98e8fc4ec83c711b1e906eae795df2faceee84c48a2abbeecae6ab45f0f21b46
"""

import argparse
import copy
import random
import sys
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("maia3", help="a clone of github.com/CSSLab/maia3")
parser.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "static/maia/maia3-5m.onnx"))
args = parser.parse_args()
sys.path.insert(0, args.maia3)

import chess  # noqa: E402
import numpy as np  # noqa: E402
import onnx  # noqa: E402
import onnxruntime as ort  # noqa: E402
import torch  # noqa: E402
from huggingface_hub import hf_hub_download  # noqa: E402
from onnx import TensorProto, helper, numpy_helper  # noqa: E402

from maia3.dataset import tokenize_board  # noqa: E402
from maia3.model_registry import apply_model_config, resolve_model_spec  # noqa: E402
from maia3.uci import load_model  # noqa: E402

cfg = argparse.Namespace(
    device="cpu",
    trust_checkpoint=False,
    checkpoint_path=hf_hub_download("UofTCSSLab/Maia3-5M", "maia3-5m.pt"),
)
apply_model_config(cfg, resolve_model_spec("maia3-5m"))
model = load_model(cfg)


class Rms(torch.nn.Module):
    def __init__(self, norm):
        super().__init__()
        self.weight = norm.weight
        self.eps = norm.eps if norm.eps is not None else torch.finfo(torch.float32).eps

    def forward(self, x):
        return x * torch.rsqrt(x.pow(2).mean(-1, keepdim=True) + self.eps) * self.weight


def decompose(module):
    for name, child in module.named_children():
        if isinstance(child, torch.nn.RMSNorm):
            setattr(module, name, Rms(child))
        else:
            decompose(child)


class Heads(torch.nn.Module):
    """The move and value heads; the ponder head only matters in training."""

    def __init__(self, inner):
        super().__init__()
        self.inner = inner

    def forward(self, history, elo_self, elo_oppo):
        move, value, _ = self.inner(history, elo_self, elo_oppo)
        return move, value


def histories(count, seed):
    rnd = random.Random(seed)
    out = []
    while len(out) < count:
        board = chess.Board()
        boards = [tokenize_board(board)]
        for _ in range(rnd.randrange(0, 60)):
            moves = list(board.legal_moves)
            if not moves:
                break
            board.push(rnd.choice(moves))
            boards.append(tokenize_board(board))
        if board.is_game_over():
            continue
        recent = boards[-8:]
        out.append(torch.cat([recent[0]] * (8 - len(recent)) + recent, dim=1))
    return out


reference = Heads(model).eval()
exported = copy.deepcopy(model)
decompose(exported)
exported = Heads(exported).eval()

sample = (histories(1, 0)[0].unsqueeze(0), torch.tensor([1500.0]), torch.tensor([1500.0]))
full = args.out + ".fp32"
torch.onnx.export(
    exported,
    sample,
    full,
    opset_version=17,
    dynamo=False,
    input_names=["history", "elo_self", "elo_oppo"],
    output_names=["logits_move", "logits_value"],
    dynamic_axes={name: {0: "batch"} for name in ["history", "elo_self", "elo_oppo", "logits_move", "logits_value"]},
)

graph_model = onnx.load(full)
graph = graph_model.graph
casts = []
for init in list(graph.initializer):
    array = numpy_helper.to_array(init)
    if array.dtype == np.float32 and array.size >= 1024:
        half = numpy_helper.from_array(array.astype(np.float16), init.name + "_fp16")
        graph.initializer.remove(init)
        graph.initializer.append(half)
        casts.append(helper.make_node("Cast", [half.name], [init.name], to=TensorProto.FLOAT))
for cast in reversed(casts):
    graph.node.insert(0, cast)
onnx.checker.check_model(graph_model)
onnx.save(graph_model, args.out)
Path(full).unlink()

options = ort.SessionOptions()
options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_BASIC
session = ort.InferenceSession(args.out, options, providers=["CPUExecutionProvider"])
worst = 0.0
for elo in (600, 1500, 2600):
    for history in histories(64, elo):
        e = torch.tensor([float(elo)])
        with torch.no_grad():
            want = torch.softmax(reference(history.unsqueeze(0), e, e)[0][0], -1).numpy()
        got = session.run(None, {"history": history.unsqueeze(0).numpy(), "elo_self": e.numpy(), "elo_oppo": e.numpy()})[0][0]
        got = np.exp(got - got.max())
        worst = max(worst, float(np.abs(got / got.sum() - want).max()))
print(f"wrote {args.out}; worst move-probability error against PyTorch over 192 positions: {worst:.1e}")
assert worst < 1e-3
