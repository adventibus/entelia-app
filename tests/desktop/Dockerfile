# A person's machine without development tools: a display and the libraries a desktop has anyway.
# socat only lets the test reach the app's debugging port.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends xvfb socat procps bubblewrap xdg-utils \
      libgtk-3-0t64 libnotify4 libnss3 libxss1 libxtst6 libatspi2.0-0t64 libuuid1 libsecret-1-0 libgbm1 libasound2t64 \
 && rm -rf /var/lib/apt/lists/* && useradd -m person
