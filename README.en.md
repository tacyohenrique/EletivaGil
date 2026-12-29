# Eletiva Gil

[Português](README.md) · **English**

School elective enrollment. Students sign in using their student ID and birth date and pick an elective for their year. Administrators manage classes, capacity, enrollment periods and reports. Socket.IO updates availability in the dashboard.

## Run locally

Use Node.js 22, pnpm 10.4.1 and a development PostgreSQL database. Copy `.env.example` to `.env`, set `DATABASE_URL` and generate a unique `JWT_SECRET`. Manus configuration is only required for OAuth.

```sh
pnpm install --frozen-lockfile
pnpm exec drizzle-kit migrate
pnpm dev
```

Open `http://localhost:3000` or the port shown in the terminal. Migrations create the schema. Use a separate database with fictional classes, electives and students for tests. Access the dashboard with a student marked `isAdmin` in `students` or a Manus account with the `admin` role. There is no separate dashboard password.

## Enrollment rules

- Administrators choose which classes take part and which classes can pick each elective.
- Students select one elective open to their class.
- Administrators can import students from an `.xls` or `.xlsx` file. The panel previews every change before saving, never duplicates an ID and never deletes students missing from the file.
- After opening a new school year, administrators can move students up one year. This deletes third-year students and their enrollments and cannot be undone. Back up the database first.
- Enrollment and cancellation require an open period. Staff handle later changes.
- Disabled electives remain available to administrators for reactivation.
- Capacity cannot fall below current enrollment.
- Eight failed login attempts result in a wait of up to 15 minutes.

## Verification

```sh
pnpm check
pnpm test
pnpm build
pnpm start
```

`docker-compose.yml` sets up the app and Nginx. The database lives elsewhere, such as Neon: set `DATABASE_URL` and `JWT_SECRET` in `.env`, then configure the domain in `nginx.conf` and TLS certificates. Migrations run at startup. Outside Compose use `pnpm build && pnpm db:migrate`. Supply the initial data for your environment.

### Disposable PostgreSQL integration test

Run from the repository root in Bash after installing dependencies. Use Docker, Node.js 22 and pnpm 10.4.1 with an empty local database. If port 5432 is occupied, select another port and adjust the URL.

```bash
(
  set -e
  id=$(docker run -d --rm -p 127.0.0.1:5432:5432 -e POSTGRES_DB=app_test -e POSTGRES_USER=runner -e POSTGRES_PASSWORD=local_test postgres:18)
  trap 'docker stop "$id"' EXIT
  for i in {1..60}; do
    if docker exec "$id" pg_isready -h 127.0.0.1 -U runner -d app_test; then break; fi
    sleep 2
  done
  export DATABASE_URL="postgresql://runner:local_test@127.0.0.1:5432/app_test"
  pnpm exec drizzle-kit migrate
  pnpm test:integration
)
```

Two fictional students compete for one place. One enrollment succeeds and the other fails. After cancellation, the second student can enroll.

[Public Trello board](https://trello.com/b/1nQOP7H4)

## Moving from the old MySQL database

Stop the old site, back it up, then run `pnpm db:migrate` and `MYSQL_URL="..." DATABASE_URL="..." pnpm db:copiar-mysql` against an empty PostgreSQL database. It only reads MySQL, copies everything or nothing and prints row counts.

