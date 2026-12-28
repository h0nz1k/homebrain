"""Nákupy: purchase history from receipts, imported offers, matching and suggestions. Refs #288.

Why: the Family shopping list (HA ``todo`` entity) only knows what to buy. This package keeps
the household's receipts and the current offers next to it, so that list items can show
their last paid price, valid offers and a total per shop, and so that HomeBrain can suggest
what is probably running out.

Where it ends: HomeBrain makes no outgoing requests here. Receipts and offers arrive only
through the admin import command (``homebrain/shopping/import``); the todo entity stays the
only list and is still written only by ``family/shopping/add`` / ``update``. The rule modules
(``sizes``, ``matching``, ``rules``, ``validate``) are pure and import nothing from HA.
"""
