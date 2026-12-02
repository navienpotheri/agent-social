"""Model adapters and the registry: `adapter_for(model)` picks the adapter for a loaded model by its architecture name."""
from __future__ import annotations

from .base import ModelAdapter, loud_unknown, tensor_of, text_config
from .generic import GenericDecoderAdapter
from .gpt_oss import GptOssAdapter
from .inkling import InklingAdapter
from .nemotron_h import NemotronHAdapter
from .qwen_hybrid import QwenHybridAdapter

ADAPTER_CLASSES = (GenericDecoderAdapter, GptOssAdapter, QwenHybridAdapter, NemotronHAdapter, InklingAdapter)
REGISTRY: dict[str, type[ModelAdapter]] = {mt: cls for cls in ADAPTER_CLASSES for mt in cls.model_types}


def adapter_class_for(model) -> tuple[type[ModelAdapter], bool]:
    """(adapter class, known). Looks at the model's configuration name, then its text configuration's name, then its class name."""
    cfg = model.config
    for n in (getattr(cfg, "model_type", None), getattr(text_config(cfg), "model_type", None)):
        if n in REGISTRY:
            return REGISTRY[n], True
    cn = type(model).__name__.lower().replace("_", "")
    for mt, cls in REGISTRY.items():
        if len(mt) > 4 and mt.replace("_", "") in cn:
            return cls, True
    return GenericDecoderAdapter, False


def adapter_for(model) -> ModelAdapter:
    cls, known = adapter_class_for(model)
    if not known:
        loud_unknown(model, str(getattr(model.config, "model_type", "?")))
    a = cls(model)
    a.known = known
    if not known:
        a.arch = f"unknown ({a.model_type}): generic guess"
        a.notes.append("unknown architecture: generic adapter used")
    return a


__all__ = ["ModelAdapter", "adapter_for", "adapter_class_for", "REGISTRY", "GenericDecoderAdapter", "GptOssAdapter", "QwenHybridAdapter", "NemotronHAdapter", "InklingAdapter", "tensor_of", "text_config"]
