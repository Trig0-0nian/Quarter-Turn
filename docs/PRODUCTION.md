# From one device to a hosted service

Quarter Turn runs without a server. Rooms live in the browser. This page lists what a version with accounts and shared rooms would need. None of it is wired up today.

## 1. Swap the repository

Every read and write of a room goes through `RoomRepo` in `src/state/rooms.ts`:

```ts
interface RoomRepo {
  list(): Promise<Room[]>;
  save(room: Room): Promise<Room>;
  remove(id: string): Promise<void>;
}
```

A hosted version provides a second object with the same three methods. The views, the optimistic updates and the rollback stay as they are. Keep `localRepo` as the offline copy and send queued changes when the network returns.

## 2. Tables

PostgreSQL. Readings are separate rows, because they only ever get added.

```sql
create table venues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now()
);

create table members (
  venue_id uuid not null references venues on delete cascade,
  user_id uuid not null,
  role text not null check (role in ('owner', 'staff')),
  primary key (venue_id, user_id)
);

create table rooms (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  width_m numeric(5, 2) not null check (width_m between 2 and 40),
  depth_m numeric(5, 2) not null check (depth_m between 2 and 40),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table room_tables (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references rooms on delete cascade,
  label text not null check (char_length(label) between 1 and 12),
  kind text not null check (kind in ('cafe', 'bistro', 'dining', 'workbench', 'washer')),
  x_m real not null,
  y_m real not null,
  angle_rad real not null,
  status text not null check (status in ('new', 'rocks', 'still', 'shimmed')),
  gap_mm real,
  shim_foot char(1) check (shim_foot in ('A', 'B', 'C', 'D')),
  shim_mm real
);

create table readings (
  id bigint generated always as identity primary key,
  room_id uuid not null references rooms on delete cascade,
  table_id uuid not null references room_tables on delete cascade,
  taken_by uuid not null,
  taken_at timestamptz not null default now(),
  source text not null check (source in ('phone', 'practice', 'typed')),
  x_m real not null,
  y_m real not null,
  angle_rad real not null,
  wobble_mm real not null check (wobble_mm between -60 and 60),
  error_mm real not null check (error_mm > 0)
);
```

## 3. Indexes

```sql
create index on members (user_id);
create index on rooms (venue_id, updated_at desc);
create index on room_tables (room_id);
create index on readings (room_id, taken_at desc);
create index on readings (table_id, taken_at desc);
```

The planner reads the last 400 readings of one room, which the fourth index covers.

## 4. Row level security

```sql
alter table venues enable row level security;
alter table members enable row level security;
alter table rooms enable row level security;
alter table room_tables enable row level security;
alter table readings enable row level security;

create function is_member(v uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from members where venue_id = v and user_id = auth.uid());
$$;

create policy "members see their venue" on venues for select using (is_member(id));
create policy "members see each other" on members for select using (is_member(venue_id));
create policy "members use rooms" on rooms for all using (is_member(venue_id)) with check (is_member(venue_id));
create policy "members use tables" on room_tables for all
  using (exists (select 1 from rooms r where r.id = room_id and is_member(r.venue_id)))
  with check (exists (select 1 from rooms r where r.id = room_id and is_member(r.venue_id)));
create policy "members read readings" on readings for select
  using (exists (select 1 from rooms r where r.id = room_id and is_member(r.venue_id)));
create policy "members add their own readings" on readings for insert
  with check (taken_by = auth.uid() and exists (select 1 from rooms r where r.id = room_id and is_member(r.venue_id)));
```

There is no update or delete policy on readings on purpose. `auth.uid()` is the Supabase helper; use the matching function elsewhere. Creating a venue and its first owner should happen together in one server function.

## 5. Two people, one room

`rooms.version` guards against lost work. Update with `where id = $1 and version = $2`, set `version = version + 1`, and treat zero rows as a conflict. The app then keeps both sets of readings and asks only when the same table was moved twice.

## 6. The phone link

The built-in public relays are fine for a demo and come with no promises. For a service, run a relay (Mosquitto, EMQX or HiveMQ) behind TLS, set `VITE_LINK_BROKERS`, and limit each client to `quarter-turn/1/#`, 20 messages a second and 16 KB a message. Messages stay encrypted end to end.

Guest labels use the same relay with a key for each room. A label holds that key, so anyone who scans one could send a false report. The worst it can do is ask someone to rock a table. For a service, sign each label for its own table and limit reports to one a minute for each table.

## 7. Headers

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-<hash of the inline theme script>'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' wss:; worker-src 'self' blob:; frame-ancestors 'none'
Permissions-Policy: accelerometer=(self), gyroscope=(self), screen-wake-lock=(self), camera=(), microphone=(), geolocation=()
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
```

`no-referrer` matters because room links can be long and private.

## 8. Before calling it a measuring tool

- Compare against feeler gauges on real tables, with at least five phone models and three floors.
- Publish that table next to the simulated one.
- Store the phone model with each reading, so a bad sensor can be spotted.
