# Company Landing Page

A responsive company landing page (HTML5 + CSS3) whose contact form stores messages
in PostgreSQL. The stack runs with Docker Compose and is deployed by a Jenkins
declarative pipeline. No secrets or environment-specific values are stored in the repository.

## Application Overview

Sections: navigation bar, hero, About Us, Services (three cards), Why Choose Us,
Contact, and footer.

### Why a database?

The contact form used to open an email draft, so a message could be lost. Now the form
posts to a small Node.js API that validates the input and saves it in the
`contact_messages` table in PostgreSQL. Every enquiry is stored permanently, can be
queried or exported, and survives container restarts and redeployments.

```
Browser -> web (Nginx, host port 9090) -> api (Node.js :3000) -> db (PostgreSQL :5432)
                                                                      |
                                                           Docker volume (persistent)
```

## Project Structure

```
company-website/
├── index.html           Page markup and sections
├── style.css            Styling, hover effects, responsive rules
├── nginx.conf           Serves the site and proxies /api to the API
├── Dockerfile           Web image (Nginx)
├── docker-compose.yml   Runs web, api and db together
├── .env.example         Example variables for LOCAL use (copy to .env)
├── .gitignore           Keeps .env out of Git
├── Jenkinsfile          CI/CD pipeline
├── README.md            This file
└── api/
    ├── Dockerfile       API image (Node.js)
    ├── package.json
    └── server.js        Contact endpoint and health check
```

## How Docker and Docker Compose Are Used

| Service | Image | Purpose |
|---|---|---|
| `web` | Built from `./Dockerfile` (nginx:stable-alpine) | Serves HTML/CSS, proxies `/api/` to `api`. Published on host port 9090. |
| `api` | Built from `./api/Dockerfile` (node:20-alpine) | Validates and saves contact messages. Creates the table on startup. |
| `db` | `postgres:16-alpine` | Stores data in the named volume `company-website-pgdata`. Not exposed to the host. |

A health check makes `db` healthy first, then `api` starts, then `web`.

### Database persistence

PostgreSQL data lives in the named volume `company-website-pgdata`, outside the container.

- `docker compose down` removes containers and keeps the data.
- `docker compose down -v` deletes the volume and all data.

### Run locally

```bash
cp .env.example .env            # then set POSTGRES_USER and POSTGRES_PASSWORD
docker compose up -d --build
```

Open http://localhost:9090 and submit the form. View stored messages:

```bash
docker compose exec db psql -U <POSTGRES_USER> -d companydb \
  -c "SELECT id, name, email, created_at FROM contact_messages;"
```

## Jenkins Setup (no hardcoded values)

The Jenkinsfile contains only credential IDs. Create these under
**Manage Jenkins -> Credentials -> System -> Global credentials (unrestricted)**.
Type each ID by hand with no trailing space.

| Credential ID | Kind | Value |
|---|---|---|
| `dockerhub-credentials` | Username with password | Docker Hub username + access token |
| `git-access` | Username with password | GitHub username + personal access token |
| `github-repo-url` | Secret text | GitHub repository URL |
| `dockerhub-repository` | Secret text | Docker Hub repository name (e.g. `company-website`) |
| `postgres-user` | Secret text | Database user name |
| `postgres-password` | Secret text | Database password |

The images are `<dockerhub username>/<dockerhub-repository>` (web) and
`<dockerhub username>/<dockerhub-repository>-api` (API).

## Jenkins Deployment Process

Two agents are used. The Jenkins controller never builds or deploys.

| Stage | Agent | What happens |
|---|---|---|
| Fetch GitHub Repository | build-server | Clones the repository |
| Build Docker Images | build-server | Builds web and API images (tagged with build number and `latest`) |
| Login to Docker Hub | build-server | Logs in with Jenkins credentials |
| Push Images | build-server | Pushes both images |
| Fetch Compose File | deploy-agent | Clones the repository (for `docker-compose.yml`) |
| Pull and Start Containers | deploy-agent | Logs in, pulls new images, runs `docker compose up -d` with secrets from Jenkins |
| Verify Deployment | deploy-agent | Checks the website and `/api/health` (tests the database connection) |

The site is available at `http://<deployment-server-ip>:9090`.

### Agent prerequisites

- **build-server:** Git and Docker; Jenkins user in the `docker` group.
- **deploy-agent:** Git, Docker, Docker Compose plugin (`docker compose version`), `curl`;
  Jenkins user in the `docker` group; inbound TCP 9090 open.

## Security Notes

- No passwords, tokens, URLs or keys are stored in the repository. `.env` is git-ignored.
- Secrets exist only in Jenkins Credentials and are masked in build logs.
- The database is not published to the host. Only the web container is reachable.
- The API uses parameterized queries and limits input length.
- The database password is applied only when the volume is first created. Changing the
  Jenkins secret later does not change an existing database's password.
- The pipeline never runs `docker compose down -v`, so data survives redeployments.
# company-website
