# Linking a brokerage to Brief

Today Brief prepares an order and the investor sends it to the broker by app, WhatsApp, phone or email. This page is what a licensed broker would provide so the order goes straight into its own system. The broker keeps the client, the money, the custody and the execution. Brief never holds funds or passwords.

## What the broker provides

| Call | What it does |
|---|---|
| `GET /oauth/authorize`, `POST /oauth/token` | The client signs in on the broker's own page. Authorization code with PKCE; short-lived access tokens |
| `GET /v1/account` | Cash available, fee rate, account status |
| `GET /v1/positions` | Ticker, quantity, average cost |
| `POST /v1/orders` | Places an order; returns the broker's order number |
| `GET /v1/orders?since=` | Orders and their state |
| `DELETE /v1/orders/{id}` | Asks to cancel |

An order:

```json
{"client_order_id": "k3x9q", "ticker": "TASC", "side": "buy", "quantity": 500, "limit_price": "13.60", "validity": "day"}
```

States: `received`, `accepted`, `rejected` (with a reason), `partly_filled`, `filled`, `cancelled`, `expired`.

## Rules for both sides

- `client_order_id` is unique. Sending the same one twice must return the first order, never create a second.
- Prices are decimal strings, not floating-point numbers.
- The broker checks funds, shares, limits and session hours. Brief shows the broker's answer as it is.
- HTTPS only, one client key per app, and a separate test environment before any real order.

## To agree in writing

- That the broker's licence covers orders received through a third party's app, confirmed with the Iraqi Securities Commission
- Who answers client complaints, and how fast a wrong order is reported
- What Brief earns: a share of commission or a fee per opened account, shown to the client
- How either side ends the link, and what happens to open orders
