# El Ghazaly Admin Dashboard

[![Runtime](https://img.shields.io/badge/runtime-Cloudflare%20Pages-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/pages/functions/)
[![Storage](https://img.shields.io/badge/storage-Workers%20KV-F38020?logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/kv/)
[![Interface](https://img.shields.io/badge/interface-Arabic%20RTL-6E2B4A)](https://github.com/gaber111/el-ghazaly-admin#overview)
[![Stack](https://img.shields.io/badge/stack-vanilla%20JS-f7df1e?logo=javascript&logoColor=black)](https://github.com/gaber111/el-ghazaly-admin#tech-stack)
[![Auth](https://img.shields.io/badge/auth-HMAC%20%2B%20PBKDF2-4B5563)](https://github.com/gaber111/el-ghazaly-admin#security-and-data-handling)

> لوحة إدارة داخلية لمتجر الغزالي: الأوردرات، التقييمات، الكوبونات، المنتجات، العملاء، الموظفين والشيفتات، الصلاحيات، تقارير المبيعات، والزوار. عربي بالكامل (RTL)، ورا بوابة دخول، وكل صلاحية فيها مفروضة على السيرفر.

A private operations dashboard for the El Ghazaly online store. It runs next to the public storefront as a separate application: the shop keeps selling, and the team gets one place for orders, moderation, catalogue, staff and numbers.

**Developed by Ahmed Gaber — Gaber Group Agency**

---

## Table of contents

- [Overview](#overview)
- [Screenshots](#screenshots)
- [Features](#features)
- [Tech stack](#tech-stack)
- [Project structure](#project-structure)
- [Getting started](#getting-started)
- [Environment variables](#environment-variables)
- [Security and data handling](#security-and-data-handling)
- [Author](#author)

---

## Overview

The dashboard reads the shop's real orders, writes status changes back to the sheet the store already uses, and publishes a product feed the storefront consumes. Everything else (accounts, shifts, coupons, review moderation, analytics, audit trail) lives in Workers KV behind a signed session.

Design goals, in order:

1. **The shop cannot break because of the dashboard.** Analytics failures are swallowed, storage writes are coalesced, and no dashboard path can fail a storefront request.
2. **Permissions are server-side.** Hiding a button is a convenience; every route checks the permission again.
3. **Money and customer contact data never leave the server for accounts that may not see them.** The payload is stripped, not the UI.

---

## Screenshots

| Orders | Sales reports |
| --- | --- |
| ![Orders](screenshots/01-orders.png) | ![Sales reports](screenshots/04-reports.png) |

| Coupons | Live visitors |
| --- | --- |
| ![Coupons](screenshots/03-coupons.png) | ![Live visitors](screenshots/05-visitors.png) |

| Staff and permissions | Settings |
| --- | --- |
| ![Staff and permissions](screenshots/06-staff.png) | ![Settings](screenshots/07-settings.png) |

> **Redacted on purpose.** Customer names, phone numbers, delivery locations, order amounts, coupon codes and staff names are masked in every image above. The visitor numbers come from a short demo session, not from real traffic. No customer data appears anywhere in this repository.

---

## Features

### Orders
- Live order list from the shop's Google Sheet, with status filters and search by code, phone or product.
- Status changes (new, confirmed, out for delivery, delivered, cancelled) written back to the sheet.
- Money and contact fields removed server-side for accounts without the matching permission.
- Shipping-label printing with barcode, courier layout and the collect-on-delivery total.

### Review moderation
- Pending, published and hidden queues; approve, hide and reply.
- The storefront API key stays on the server; the browser never sees it.

### Coupons
- Create, edit in place, stop and delete.
- Percentage or fixed amount, minimum and maximum invoice, discount cap, start and expiry dates, total usage limit and per-customer limit.
- Every rejection returns a distinct code plus a customer-facing Arabic message: not found, stopped, expired, not started yet, used up, used before, below minimum with the shortfall, above maximum with the excess.
- Each change is written to the audit trail with a field-by-field diff.

### Products
- Add and edit products with images, colours, sizes and per-size stock; ids are permanent and never reused.
- Publishes a machine-readable feed the storefront reads, so the catalogue has one source of truth.

### Customers
- Aggregated from real orders: order count, lifetime value, governorate, last order.

### Staff, shifts and permissions
- Staff accounts with PINs: add, rename, suspend, reactivate, reset PIN.
- 27 permissions across nine sections, with employee defaults that match what staff could already do and a manager who always has everything.
- Shifts: start, break, end (ending requires the account PIN), live on-shift cards, per-employee hours and breaks.
- Per-employee activity log built from the same audit trail as the global log.

### Sales reporting
- Today, last 7 days and month: revenue, net of shipping, discounts, average order value, item count.
- 14-day revenue chart, best-selling products by quantity and value, order-status breakdown.
- Computed from real order rows, not from counters.

### Live visitors
- "In the store now" counter (distinct devices that sent a heartbeat in the last five minutes), today's uniques, page views, yesterday comparison, top products and referrer sources in Arabic.
- Anonymous by design: a random id in `localStorage`, the page path and the referrer host. No cookies, no IP addresses, no personal data.

### Browser push for new orders
- Web Push with VAPID and a service worker: a notification for every new order, even with the dashboard closed. Clicking it opens the order list.
- No paid SMS or messaging provider involved.

### Activity log
- Every status change, shift event, coupon edit and account change is recorded with who, when and what changed.

---

## Tech stack

| Layer | Choice |
| --- | --- |
| Runtime | Cloudflare Pages Functions (a single `_worker.js` router) |
| Storage | Cloudflare Workers KV: accounts, shifts, coupons, audit trail, product feed, analytics rollups |
| Front end | Vanilla JavaScript and hand-written CSS, no framework, no build step |
| Auth | Stateless HMAC-signed session cookie, PBKDF2-hashed PINs (100k iterations) |
| Push | Web Push with VAPID, RFC 8291 encryption through Web Crypto |
| Orders | Google Apps Script bridge in front of the shop's Google Sheet |

There is no bundler on purpose: what you edit is what gets deployed.

---

## Project structure

```text
.
├── site/
│   ├── _worker.js          # the server: router, auth, permissions, every API route
│   ├── index.html          # login and app shell
│   ├── manage.html         # same shell, manager entry point
│   ├── sw.js               # service worker: push display and notification clicks
│   └── assets/
│       ├── app.js          # the SPA: views, state, rendering, API calls
│       ├── style.css       # design system, brand #6E2B4A, RTL
│       └── logo.svg        # gazelle mark
├── screenshots/            # images used by this README
└── README.md
```

---

## Getting started

### Prerequisites

- Node.js 18 or newer (for `wrangler`).
- A Cloudflare account with one KV namespace.

### Run locally

```bash
git clone https://github.com/gaber111/el-ghazaly-admin.git
cd el-ghazaly-admin
npx wrangler pages dev site --kv IMAGES
```

The app is then served on `http://localhost:8788`. On a fresh install it asks for the setup token to create the first manager account; after that, every sign-in is a name plus a four-character PIN.

### Deploy

```bash
# one time: create the KV namespace and bind it as IMAGES on the Pages project
npx wrangler kv namespace create ghazaly-admin-images

# set the secrets listed below, then deploy
npx wrangler pages deploy site --project-name el-ghazaly-admin --branch main
```

No database, no cron job and no queue are required.

---

## Environment variables

All values are secrets, set with `npx wrangler pages secret put <NAME>`. Placeholders only: never commit real values.

| Name | Kind | Purpose |
| --- | --- | --- |
| `IMAGES` | KV binding | Accounts, shifts, coupons, audit trail, product feed, analytics |
| `SESSION_SECRET` | secret | HMAC key that signs the session cookie |
| `SETUP_TOKEN` | secret | One-time token that allows creating the first manager account |
| `UPSTREAM_TOKEN` | secret | Token for the Apps Script bridge that reads and writes the orders sheet |
| `REVIEWS_KEY` | secret | Key for the storefront review API, used server-side only |
| `VAPID_PUB` | secret | VAPID public key (base64url, uncompressed P-256 point) |
| `VAPID_PRIV` | secret | VAPID private key (base64url scalar) |
| `VAPID_SUB` | secret | VAPID subject, for example `mailto:you@example.com` |
| `PUSH_KEY` | secret | Shared token the storefront uses to trigger a new-order push |

Generate a VAPID key pair once:

```bash
openssl ecparam -name prime256v1 -genkey -noout -out vapid.pem
openssl ec -in vapid.pem -text -noout
```

---

## Security and data handling

- Every API route calls `can(session, 'permission')`. A staff account calling a route directly gets `403` with the name of the missing permission.
- Money and customer contact fields are removed from the response payload, so they never reach the browser of an account that may not see them.
- PINs are hashed with PBKDF2-SHA256, 100,000 iterations and a per-account salt, and are never logged.
- Sessions are stateless and signed; the cookie carries an expiry, the role and the account id.
- Visitor analytics stores an anonymous device id, the page path and the referrer host. No IP addresses, no cookies, no personal data.
- Analytics is written to KV from memory at most once every five minutes per instance, so a traffic spike cannot exhaust the storage quota or slow the dashboard.

---

## Author

**Ahmed Gaber**

Computer Science student at Mansoura University, founder of Nexora.

- GitHub: [github.com/gaber111](https://github.com/gaber111)
- Email: [ahmed.kh.gaber111@gmail.com](mailto:ahmed.kh.gaber111@gmail.com)

© 2026 Ahmed Gaber. All rights reserved.
