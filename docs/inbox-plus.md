# Inbox Plus (display only)

Inbox Plus is a capability of the `inbox` product in Oxy's product-access ledger
(Oxy One Pro, Max and Ultra; not Go). **This repo enforces nothing.** Limits,
send quotas and attachment sizes are enforced by oxy-api, which resolves an
account's plan from its own subscription or the ledger's `inbox:plus` grant and
fails closed (OxyHQ/oxy `docs/products/inbox-plus.md`).

The client's only part is a label: `GET /email/quota` returns `plan`
(`free | plus | pro | business`, optional) and Settings → Storage shows a "Plan:
Inbox Plus" row when it is `plus`. A value the client does not know parses as
absent. Nothing is unlocked, hidden or allowed from `plan`; if the label is
wrong the server still refuses.
