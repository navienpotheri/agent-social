import pytest

from interventions import planted


@pytest.fixture(scope="session")
def tiny():
    """The planted-mechanism model, trained once per test session (about 20 seconds on a CPU)."""
    p = planted.trained(0)
    assert p.accuracy > 0.95, f"the planted model did not learn the task (accuracy {p.accuracy})"
    return p.model
