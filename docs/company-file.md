# A company in one file

Countersign knows no business by name. Everything about one is in a JSON file, such as [`companies/guesthouse.json`](../companies/guesthouse.json). Under **Rules** on the site, download any sample, edit it and load it back. It stays in your browser. For stock alone there is a shorter way: **check your own stock list** makes this file from a pasted spreadsheet.

```json
{ "startsAt": "2026-12-29T07:00:00+01:00", "company": { }, "entries": [ ], "floor": { } }
```

`startsAt` is the moment the records are looked at, with its time zone.

## company

| Field | What it holds |
|---|---|
| `name`, `industry`, `currency` | Text, text, and a three-letter code |
| `limits` | `cash` you can use, and the most for one order (`singleOrder`) |
| `departments` | `id`, `name`, and the `contact` who is responsible |
| `items` | The things you watch |
| `rules` | What counts as a problem |

Ids are short lower-case words, such as `cold-room`.

**Items** have an `id`, `name`, `unit` and one of three kinds:

| `kind` | Also needs |
|---|---|
| `stock` | `deliveries` (`id`, `name`, `days`, `fee`, `unitCost`) and `orderOptions` (`quantity`, `delivery`). Optional `supplier` (`id`, `sku`), and `alsoSoldBy`, a list of others in the same form |
| `budget` | `approvedLimit` and `period` (`from`, `to`) |
| `equipment` | `checks` (`id`, `label`, `cost`, `hours`, and `inspects`: can it find the cause?) |

**Rules** have an `id`, `type`, `item`, `department`, `enabled`, and every setting of their type:

| `type` | For | Settings |
|---|---|---|
| `stock_shortage` | `stock` | `minimumDaysCover`, `averageOverDays`, `minimumDaysRecorded`, `staleAfterHours` |
| `overspending` | `budget` | `failAbovePercent`, `staleAfterDays` |
| `rising_reading` | `equipment` | `limit`, `readingsInARow`, `risingBy`, `staleAfterHours` |

## entries

Each record has a unique `id`, an `item`, a `type`, a full date and time (`at`), `"source": "sample"`, and usually a `value`.

| Kind | Types |
|---|---|
| `stock` | `count`, `use`, `delivery` |
| `budget` | `expense`, `credit` and `limit_change` (each with a `note`), `transfer` (with `fromItem`) |
| `equipment` | `reading`, `inspection` (with a `note` and no value) |

## floor (optional)

Without it, the site lays your items out in rows. With it, you draw your own floor on a grid: `size`, the row people walk along (`aisle`), `zones` (one per department) and `objects`. Kinds of object: `stack`, `room`, `machine`, `desk`, `shelf`, `counter`, `belt`, `crates`, `bed`. An object with an `item` shows that item's real state.

## Mistakes

A file with anything wrong is refused with the reasons, and nothing is half loaded. Leaving a bad record out quietly could hide a problem.

## From another agentic site

The same engine is shared as the action `check_operations` on Countersign's bridge. Any site may call it. Send `company` and `records` (this file's `entries`) as JSON text, and `now`. It returns each rule's result, its reason and the ids of the records behind it. It runs in the visitor's browser and stores nothing.

[`sites/supplier/check-with-countersign.js`](../sites/supplier/check-with-countersign.js) is a working client to copy, and [`sites/supplier/warehouse.js`](../sites/supplier/warehouse.js) is a complete example with its own company and records.
