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

## Install

Needs systemd, Git and polkit, plus Docker for jobs with an image. Building needs [Blood](https://github.com/anomalyco/blood) 0.0.19 and Clang 16+.

```sh
BLOOD_CPU=generic blood build -o systemd-build
sudo ./install.sh
```

Then set `repos` in `/etc/systemd-build.yml` to the URL or directory that holds your repositories. For a directory, let the build users read it with `git config --system --add safe.directory '/srv/git/*'` (Git 2.46+), or list each repository.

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
- **Isolation:** concurrent `build@` units share one dynamic user, `build`, so they are separate from the system but not strongly from each other. Only build code you trust.

## Tests

`blood test` runs the unit tests. `test/e2e.sh` installs systemd-build and pushes to real repositories; it changes the system, so run it only on a throwaway machine. CI runs both on x86-64 and arm64.
