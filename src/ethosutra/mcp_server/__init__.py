"""Ethosutra MCP: a scoped, optional interface between an intelligence client and one decision.

``tickets`` (no SDK needed) holds the scoping and validation; ``server`` exposes it over stdio with the
official MCP SDK (``uv sync --inexact --extra mcp``). Universe A uses direct structured requests, the
pre-specified default; this interface is not part of its protocol.
"""
