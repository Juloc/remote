# The image of the app: one container (OPS-01). Built from the root of the repository (the Compose file does that):
#   docker build .
# APP_DIR is the folder of the app, BASE_DIR the folder that holds the copy of the base (src/, VERSION; ui/ while a module still embeds it).
ARG APP_DIR=src/Remote
ARG BASE_DIR=base

# The SDK always runs on the platform of the builder, also when the image is built for arm64: the output is plain .NET.
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG APP_DIR
ARG BASE_DIR
WORKDIR /src
COPY global.json Directory.Build.props Directory.Packages.props ./
COPY ${BASE_DIR}/VERSION ${BASE_DIR}/VERSION
COPY ${BASE_DIR}/src ${BASE_DIR}/src
COPY ${APP_DIR} ${APP_DIR}
# The commit comes from the caller (CI); it only shows in "About". The version stands in Directory.Build.props.
ARG COMMIT=
RUN dotnet publish ${APP_DIR}/Remote.csproj -c Release -o /app -p:SourceRevisionId=${COMMIT}

FROM mcr.microsoft.com/dotnet/aspnet:10.0
# H.264 for the screen stream: libopenh264 2.4.1 (Ubuntu package libopenh264-7, BSD, about 1 MB). This is the exact version the encoder is checked
# against; the Alpine package is another one (2.6.0) and is therefore not used.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends libopenh264-7 && rm -rf /var/lib/apt/lists/*
# Hardware encoding on a graphics card (VAAPI): libva (MIT) and the driver for Intel GPUs (intel-media-va-driver, MIT/BSD, Ubuntu universe, about 13 MB).
# Without a GPU in the container (no /dev/dri) they only sit there and the server encodes on the CPU. For another GPU:
# --build-arg VAAPI_PACKAGES="libva2 libva-drm2 mesa-va-drivers" (AMD) or "... i965-va-driver" (older Intel); empty turns it off.
ARG VAAPI_PACKAGES="libva2 libva-drm2 intel-media-va-driver"
# The Intel drivers exist only for amd64: on arm64 (the build makes both) only libva stays.
RUN if [ -n "$VAAPI_PACKAGES" ]; then \
      pkgs="$VAAPI_PACKAGES"; \
      if [ "$(dpkg --print-architecture)" != amd64 ]; then pkgs=$(printf '%s' "$pkgs" | sed 's/intel-media-va-driver//; s/i965-va-driver//'); fi; \
      apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends $pkgs && rm -rf /var/lib/apt/lists/*; \
    fi
WORKDIR /app
COPY --from=build /app .
# BASE_DATA: the folder for the server's own key file; the volume data in the Compose file, so it survives an update (AUTH-04)
ENV ASPNETCORE_HTTP_PORTS=8080 BASE_DATA=/data
# Little memory (0.4, measured on caddy: an idle app around 50-65 MB of its own memory): the workstation collector without a background thread,
# conserve memory, a hard heap ceiling of 512 MB (not the family's 192: a VNC session keeps two copies of the desktop, and two 4K screens did not fit;
# docs/DECISIONS.md 62), a small first generation,
# no dynamic profile-guided optimisation (it keeps extra code and counters for a CPU gain an admin app does not need).
ENV DOTNET_gcServer=0 DOTNET_gcConcurrent=0 DOTNET_GCConserveMemory=7 DOTNET_GCHeapHardLimit=0x20000000 DOTNET_GCgen0size=0x400000 DOTNET_TieredPGO=0
# What the Compose file does not say lives here (OPS-02): the user, the owner of the data folder, the health check, the start command.
RUN mkdir /data && chown $APP_UID /data
USER $APP_UID
EXPOSE 8080
# healthy means the server answers /api/health with 200, which needs the database too (OPS-04). The runtime image has no curl or wget, so bash asks over
# its /dev/tcp: a few milliseconds of CPU, where starting a whole runtime every 30 seconds costs far more when idle.
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 CMD ["bash", "-c", "exec 3<>/dev/tcp/127.0.0.1/8080 && printf 'GET /api/health HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3 && read -r -t 5 _ status _ <&3 && [ \"$status\" = 200 ]"]
ENTRYPOINT ["dotnet", "Remote.dll"]
