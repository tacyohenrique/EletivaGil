# Eletiva Gil

[Português](README.md) · **English**

School elective enrollment. Students sign in using their student ID and birth date and pick an elective for their year. Administrators manage classes, capacity, enrollment periods and reports. Socket.IO updates availability in the dashboard.

## Run locally

Use Node.js 22, pnpm 10.4.1 and a development MySQL database. Copy `.env.example` to `.env`, set `DATABASE_URL` and generate a unique `JWT_SECRET`. Manus configuration is only required for OAuth.

```sh
pnpm install --frozen-lockfile
pnpm exec drizzle-kit migrate
pnpm dev
```

Open `http://localhost:3000` or the port shown in the terminal. Migrations create the schema. Use a separate database with fictional classes, electives and students for tests. Access the dashboard with a student marked `isAdmin` in `students` or a Manus account with the `admin` role. There is no separate dashboard password.

Use `allowPublicKeyRetrieval=true` only locally or inside the Compose network. Use TLS for remote databases.

## Enrollment rules

- Administrators choose which classes take part and which classes can pick each elective.
- Students select one elective open to their class.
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

`docker-compose.yml` sets up MySQL, the app and Nginx. Configure passwords, the domain in `nginx.conf` and TLS certificates. Migrations run at startup. Outside Compose use `pnpm build && pnpm db:migrate`. Supply the initial data for your environment.

### Disposable MySQL integration test

Run from the repository root in Bash after installing dependencies. Use Docker, Node.js 22 and pnpm 10.4.1 with an empty local database. If port 3306 is occupied, select another port and adjust the URL.

```bash
(
  set -e
  id=$(docker run -d --rm -p 127.0.0.1:3306:3306 -e MYSQL_RANDOM_ROOT_PASSWORD=yes -e MYSQL_DATABASE=app_test -e MYSQL_USER=runner -e MYSQL_PASSWORD=local_test mysql:8.4)
  trap 'docker stop "$id"' EXIT
  for i in {1..60}; do
    if docker exec "$id" mysqladmin ping -h 127.0.0.1 --silent; then break; fi
    sleep 2
  done
  docker exec "$id" mysqladmin ping -h 127.0.0.1 --silent
  export DATABASE_URL="mysql://runner:local_test@127.0.0.1:3306/app_test?allowPublicKeyRetrieval=true"
  pnpm exec drizzle-kit migrate
  pnpm test:integration
)
```

Two fictional students compete for one place. One enrollment succeeds and the other fails. After cancellation, the second student can enroll.

[Public Trello board](https://trello.com/b/1nQOP7H4)
