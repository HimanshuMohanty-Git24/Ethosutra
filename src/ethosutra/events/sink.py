"""Event sinks: where emitted events go after being applied to state."""

from __future__ import annotations

from dataclasses import replace
from typing import Protocol

from ethosutra.events.model import Event


class EventSink(Protocol):
    def append(self, event: Event) -> Event:
        """Persist ``event`` and return it with sequence numbers assigned."""
        ...


class MemorySink:
    """In-memory sink used by tests and dry runs."""

    def __init__(self) -> None:
        self.events: list[Event] = []
        self._sseq: dict[str, int] = {}

    def append(self, event: Event) -> Event:
        sseq = self._sseq.get(event.society, 0) + 1
        self._sseq[event.society] = sseq
        stored = replace(event, seq=len(self.events) + 1, sseq=sseq)
        self.events.append(stored)
        return stored

    def for_society(self, society: str) -> list[Event]:
        return [e for e in self.events if e.society == society]
