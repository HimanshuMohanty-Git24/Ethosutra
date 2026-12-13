"""Ethosutra V3 — the living world (MasterPromptV3.md).

A multigenerational world engine that runs beside the V2 hourly engine (which stays unchanged so that V2
runs replay exactly). Components, named after the directive:

* ``calendar``   CHRONOS: the integer day clock and calendar;
* ``atlas``      PRAKRITI: procedural regional atlas, rivers, resources, path finding;
* ``state``      authoritative world state (columnar numeric state kept apart from text memories);
* ``lazy``       exact piecewise-linear quantities and threshold crossings (adaptive time);
* ``demography`` JIVA: biology, hazards, births, deaths, families, inheritance;
* ``economy``    SAMAAJ (economy): household planning, production, storage, exchange, construction;
* ``knowledge``  SMRITI / MAYA: beliefs, memories, testimony, technology graph, research;
* ``society``    SAMAAJ (institutions), settlements, conflict, migration, contact;
* ``policy``     agent-authored personal policies (bounded declarative schema);
* ``manas``      MANAS: the layered cognitive router, budgets, external deliberation;
* ``laya``       the local Laya decision provider;
* ``engine``     the event-driven multirate scheduler that ties the processes together;
* ``archive``    ITIHASA: event store, frames, checkpoints, decision records;
* ``runner``     run orchestration, provenance, pause/resume;
* ``analysis``   integrity gates and outcome measurements;
* ``views``      read-only data for Ethosutra Live (DRISHTI).
"""
