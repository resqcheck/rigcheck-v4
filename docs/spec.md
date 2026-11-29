# rigcheck spec

rigcheck is inventory first: every supply, piece of equipment and seal lives in one
location tree, and vehicle checks are built on top of that tree and write back to it.
Chuck, the agency's supply officer, sets it all up.

## Locations
One tree of locations, any number of levels deep. Chuck builds it once; checks reuse it.

    Headquarters
    ├─ Main repository
    │  └─ Locked cabinet
    │     ├─ Bins (however he sets them up)
    │     └─ Sealed medication inserts
    ├─ Ambulance 1A / 1B
    └─ Supervisor 1
    Station 2  → Ambulance 2
    Station 3  → Satellite repository, Ambulance 3A / 3B, Supervisor 2
    Station 4  → Ambulance 4
    Station 5  → Ambulance 5
    Station 6  → Satellite repository, Ambulance 6A / 6B / 6C, Supervisor 3

    Ambulance (each)
    ├─ External compartment 1, 2, ...
    ├─ Internal cabinet 1
    ├─ Internal cabinet 2 (sealed)
    │  ├─ Sealed medication insert
    │  └─ Placeholder supplies (NRBs, cannulas, BVM)
    ├─ Response bag (sealed)
    │  ├─ Sealed medication insert
    │  └─ Placeholder supplies
    └─ Monitor (equipment and a location)
       └─ Cuffs, SpO2, pads, ...

    Supervisor (each)
    ├─ Trunk → spare sealed inserts, spare supplies
    └─ Response bag (sealed) → sealed insert, supplies

- Every location has a parent, a name and a type (building, repository, satellite
  repository, vehicle, compartment, cabinet, bag, insert, bin, safe, equipment).
- Some equipment is also a location: the monitor holds cuffs, SpO2 probes, hoses and pads.
- Inventory belongs to the physical truck. A unit such as 1A is a label for a shift;
  the crew picks which physical truck is running as 1A.

## Items and stock
Each item is hard-tracked or a placeholder at a given location. Chuck decides per item
whether lot and expiry are recorded.

- Hard-tracked (medications, defib pads, intubation supplies): manufacturer, distributor,
  lot, expiration, exact quantity. Moving it deducts from the source location.
- Placeholder (NRBs, cannulas, BVMs on rigs; backboards, scoops, Reeves): "supposed to be
  here: 4 NRB". Nothing deducts. Real stock is counted at the station or repository;
  when it runs low, order a new box.
- Serialized equipment (stair chairs, stretchers, monitors): serial number plus an
  assigned name such as "Stair chair 1", always quantity 1.
- Expiration is stored as a date. Days until expiration is never stored; it's calculated
  and displayed everywhere stock is listed.
- Either-or slots: "scoop or Reeves". Satisfied by either; inventory shows whichever the
  last check recorded. Only an empty slot is flagged.
- Readings: some items carry a value checks update, e.g. cylinder pressure. Inventory
  shows the latest reading, who and when, with history. O2: amber below 1250 psi,
  red below 1000 psi.

## Containers and seals
- Seals sit at three levels: Cabinet 2, the response bag, and the medication insert
  inside each.
- Inserts are identified containers (1AC in Cabinet 2, 1AB in the bag). An insert moves
  as a whole between repository, cabinet, bag and supervisor trunk; contents move with it.
- Sealing: an approved person records the seal number, e.g. "Cabinet 2: sealed #5789,
  by Chuck, on this date". Sealed = contents trusted.
- Missing or wrong seal: document it, verify contents by Chuck's method for that
  location, exchange anything wrong, reseal with a new number. The old seal is logged
  as broken with who, when and why.
- A person records a broken seal, on the inventory side or during a check.
- Every seal and break is kept in a history.

## Checks
- Built on any location or part of one: a vehicle, the main repository, part of it
  (a cabinet, or only IV and medication administration supplies), a satellite
  repository, a supervisor vehicle.
- Assignment follows agency workflow. Crews check their truck. Supervisors check their
  vehicle, out-of-service ambulances, satellite repositories and the main repository.
  Splitting and scheduling is agency policy, not the app's.
- Building one: a crew and shift section with Chuck's fields (crew, physical truck,
  odometer, pagers and radios, keys, gas meters), then sections picked from a dropdown
  of that location's sublocations.
- One shared check per unit per shift (0600-1800, 1800-0600). Driver opens it,
  technician joins it, each works different sections at the same time.
- Line types: present checkbox (backboard); either-or pick (scoop or Reeves); number
  with thresholds (O2 psi); seal entry (matches record, or broken and resealed);
  verify contents (after a broken seal). Each writes back to inventory.

## Cloning
1. Clone a vehicle's inventory layout: every sublocation and nesting, which are sealable,
   placeholder items and expected quantities. Not hard-tracked stock, not seal numbers.
2. Enter the new truck's own tracked stock with real lots and expirations.
3. Clone the check and rename it. It finds the new truck's sublocations by name.

## Users
- Chuck creates users and sets username, password and role. Usernames are unique
  within the agency.
- Roles carry permissions: who may seal and reseal, move or remove stock, build checks.
- Starting roles: admin (Chuck), supervisor, crew.

## Routines
Receiving: 30 epinephrine 1 mg (1 mg/mL) arrive. Add stock: pick the item, enter
manufacturer, distributor, lot, expiration, quantity 30, into the main repository.
Then on each of 5 ambulances remove 2 expiring vials (reason: expired) and move 2 new
ones from the repository. The repository ends at 20.

Insert exchange: sealed insert 15 in Cabinet 2 is opened on a call. At the station the
crew swaps it for sealed insert 9 from the main repository and records insert 9 and the
new Cabinet 2 seal. Insert 9 moves to 1A Cabinet 2; insert 15 moves to the main
repository flagged "opened, needs restock". A supervisor restocks and reseals it.
Crews don't record usage.

## Build order
Inventory:
1. Log in, create an agency, Users section (usernames, passwords, roles).
2. Location tree: add, nest, rename; clone a vehicle's layout.
3. Items with per-item settings (lot and expiry on or off, serialized), hard-tracked
   stock, movement log, inventory list with days until expiration.
4. Placeholder items and either-or slots.
5. Moving containers with contents; seals, breaks and seal history.
Checks:
6. Check builder. 7. Running a shared shift check with write-back.
8. Cloning checks; partial repository checks. 9. Notifications.
After a working prototype: purchase orders, reorder points, alerts, reports.
