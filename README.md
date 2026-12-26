# systemd-build

Builds Git repositories as systemd units. It replaces [`cid`](https://git.farthergate.com/cid.git): there is no daemon, each build is a unit, and the logs are in the journal.

- A job without an `image` runs as `build@REPO:REF.service`, under a dynamic user in the `systemd-build-users` group.
- A job with an `image` runs in Docker, driven by `build-docker@REPO:REF.service`.

## Build file

`build.yml` (or `build.json`) in the root of the repository. It is `cid`'s format plus `image`:

```yaml
image: node:alpine        # optional
sources:                  # other repositories to clone alongside this one
  - https://git.example.com/app.git
steps:
  - name: build
    dir: app              # optional, relative to the workspace
    shell: bash           # optional, default sh
    branch: main          # optional, only run for this branch
    commands:
      - npm ci
      - npm run build
artifacts:                # optional, files to keep if the build succeeds
  - app/dist/app.tar.gz
```

`image` can also be built first:

```yaml
image:
  build: ./ci                                   # a directory in this repository
# or
image:
  build: https://git.example.com/my-image.git:/ # REPOSITORY:/DIRECTORY
```

The repository being built is always checked out at the pushed branch, in a directory named after it. Listing it in `sources` is allowed but not needed. Each command runs in its own shell. Unknown keys are errors.

With an image, all steps share one container and run as root in it. The workspace is copied in, not mounted, so nothing reaches the host unless you add a volume (see `docker_run_args`).

`artifacts` are paths relative to the workspace, each to one file; `tar` a directory first. There are no patterns. A missing file fails the build, unless a step was skipped for its branch. They go to `/var/lib/systemd-build/artifacts`, where the last 10 builds of each branch keep theirs.

## Install

Needs systemd, Git and polkit, plus Docker for jobs with an image. Download the archive for your machine, `amd64` or `arm64`, from [Releases](https://github.com/aleksrutins/systemd-build/releases). It needs glibc 2.34 or newer. Unpack it and run the installer in it:

```sh
tar -xzf systemd-build-*-linux-amd64.tar.gz
cd systemd-build-*-linux-amd64
sudo ./install.sh
```

The program and the web frontend's assets go under `/usr/local`. For another place, set `PREFIX` after `sudo`, which drops variables set before it:

```sh
sudo PREFIX=/opt/systemd-build ./install.sh
```

`PREFIX` can't be under `/home`, `/root`, `/run/user`, `/tmp` or `/var/tmp`, which the units can't see. If its `bin` is not in `PATH`, use the full path of `systemd-build` in hooks and commands. Units and configuration always go in `/etc`, and artifacts in `/var/lib/systemd-build`.

To build it yourself, use [Blood](https://github.com/anomalyco/blood) 0.0.23 and Clang 16+, then run `install.sh` the same way:

```sh
BLOOD_CPU=generic blood build -o systemd-build
```

Then set `repos` in `/etc/systemd-build.yml` to the URL or directory that holds your repositories. For a directory, the build users need permission to read it. Each build marks the repositories it clones from there as a Git `safe.directory` for itself, so that needs no setup.

### Git hook

In each repository's `hooks/post-receive`:

```sh
#!/bin/sh
exec systemd-build post-receive -b main
```

Without `-b`, every branch is built. Commits with no build file are skipped. For a repository in a subdirectory of `repos`, add `-r org/app`.

The hook must run as the user `git`, which the polkit rule allows to start these units. Change the name in `/etc/polkit-1/rules.d/50-systemd-build.rules` if yours differs. **Don't** give that right to `systemd-build-users`: a build could then start Docker builds.

### Deploying from a build

The system is read-only to a build. To let builds write to `/var/www`, make it writable by the group and add a drop-in with `systemctl edit build@.service`:

```ini
[Service]
ReadWritePaths=/var/www
```

For jobs with an image, set `docker_run_args: ["--volume=/var/www:/var/www"]` in `/etc/systemd-build.yml`. That applies to every such job.

### Web frontend

A read-only site with every project, build, log and artifact. It has no login, so it listens only on a Unix socket that root can open:

```sh
sudo systemctl enable --now systemd-build-web.socket
```

To reach it through Cloudflare, add it to the tunnel's `config.yml` and give its hostname an Access application. **Create the Access application first**: without one, the hostname is public.

```yaml
ingress:
  - hostname: builds.example.com
    service: unix:/run/systemd-build-web.sock
  - service: http_status:404
```

If `cloudflared` doesn't run as root, let its user open the socket with `systemctl edit systemd-build-web.socket`:

```ini
[Socket]
SocketUser=cloudflared
```

A tunnel that runs in a container needs the socket mounted into it.

## Use

```sh
systemd-build submit --wait app:main      # start a build by hand, as root
journalctl -f -t systemd-build            # follow all builds
journalctl SYSTEMD_BUILD=app:main         # one branch's builds
systemctl list-units 'build*@*'           # what is running
sudo systemctl stop build@app:main        # cancel
```

`submit` picks the right unit. Names with a `-` or `/` are escaped in unit names; `systemd-escape --template=build@.service my-app:main` prints the result.

## Behaviour to know about

- **Pushes during a build:** a branch has one build at a time. If it moves meanwhile, the newest commit is built next and any in between are skipped. A push in the instant between that last check and the unit exiting can be missed; `submit` it.
- **Limits:** builds time out after an hour (`TimeoutStartSec=`). `MemoryMax=` and similar settings in a drop-in cover `build@`, but not containers, which Docker runs outside the unit. Use `docker_run_args` for those.
- **History:** the web frontend reads builds from the journal, so it goes back as far as the journal does (`SystemMaxUse=` in `journald.conf`). Builds from before it was installed are not shown.
- **Secrets:** everyone who can open the web frontend sees what builds print, including the commands themselves.
- **Isolation:** concurrent `build@` units share one dynamic user, `build`, so they are separate from the system but not strongly from each other. They can also change each other's artifacts, and any build can misreport its own result in the web frontend. Only build code you trust.

## Source layout

Each directory in `src` is a namespace, such as `systemd_build.job`:

- `job` reads build files and runs builds. What it needs from outside is declared as services in `job/service`.
- `git`, `host`, `docker`, `artifact` and `systemd/cli` provide those services.
- `event` is what happens during a build, and `history` puts builds back together from it. Only `systemd/journal` knows how events are written in the journal.
- `web` serves the frontend, and `web/page` is its HTML.
- `cli` parses the command line and picks where a job runs. `live.blood` lists the other real implementations; tests provide fakes instead.
- `spec`, `url`, `config`, `document` and `process` are small shared parts.

## Tests

`blood test` runs the unit tests. `test/e2e.sh` installs systemd-build and pushes to real repositories; it changes the system, so run it only on a throwaway machine. CI runs both on x86-64 and arm64, and installs from the archives it builds.

## Releases

Pushing a tag that starts with `v` runs CI on it, then publishes a GitHub release with the two archives it tested and their `SHA256SUMS`.

`build.yml` builds the same two archives with systemd-build itself, on a machine of either architecture: Blood cross-compiles for the other one. Their tests run only in CI.
