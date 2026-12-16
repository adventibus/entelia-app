"""Runs the Entelia system for the app, on one machine or on servers (docs/plans/mvp.md §2). It
configures and starts the components of ``entelia`` and ``entelia-sel``; it holds no SEL logic.

- ``config``: one deployment's choices → the files the Engine, the Workers and the gateway read;
- ``bootstrap``: the standard system built once from the minimal ``M0``, by ordinary execution;
- ``web``: the UI, the User API and (local only) the settings API on one origin;
- ``local``: the supervisor of a local installation;
- ``model``, ``mcp_hub``, ``sandbox``, ``policy``: what the Workers of a deployment bind. The system
  names a model, a tool server and a Sandbox runtime ``default``, ``tools`` and ``deployment``; which
  ones those are is configuration, changed without touching the system's state."""
