"""Intelligence gateway: officially supported CLI clients as inference providers.

The simulated individuals' decisions are produced by an external intelligence client (Codex, OpenCode,
Antigravity), invoked through its documented non-interactive interface. The gateway knows nothing about
the world or treatments; it turns one prompt into one reply, in an isolated, tool-free context, and
reports usage. See docs/decisions/0007-cli-intelligence-gateway.md.
"""
