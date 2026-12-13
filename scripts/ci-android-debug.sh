#!/usr/bin/env bash
set -euo pipefail

# setup-java already provides the JDK requested by React Native's Gradle
# builds. Avoid resolving an extra plugin just to download that same JDK.
settings=node_modules/@react-native/gradle-plugin/settings.gradle.kts
resolver='plugins { id("org.gradle.toolchains.foojay-resolver-convention").version("1.0.0") }'
work=$(mktemp -d)
cleanup() {
  if [[ -f "$work/original" ]]; then
    cp "$work/original" "$settings"
  fi
  rm -rf "$work"
}
trap cleanup EXIT

if grep -Fxq "$resolver" "$settings"; then
  grep -Eq '^JAVA_VERSION="17([."]|$)' "${JAVA_HOME:?Set JAVA_HOME to JDK 17}/release" || {
    echo 'Android CI requires JDK 17.' >&2
    exit 1
  }
  cp "$settings" "$work/original"
  grep -Fxv "$resolver" "$work/original" > "$settings"
  echo 'Using the installed JDK 17 instead of fetching the Foojay resolver.'
fi

# Only retry failed Gradle downloads. Never retry compiler or test errors.
for attempt in 1 2 3; do
  if (cd android && ./gradlew :app:assembleDebug --build-cache --no-daemon --stacktrace) 2>&1 | tee "$work/log"; then
    exit 0
  else
    status=("${PIPESTATUS[@]}")
  fi
  if (( status[1] != 0 )); then exit "${status[1]}"; fi
  if (( attempt == 3 )) ||
    ! grep -Eq 'Could not (GET|HEAD|download|get resource|resolve all files)|Downloading https://services.gradle.org/distributions/' "$work/log" ||
    ! grep -Eiq 'status code (429|50[0234])\b|java\.net\.(SocketTimeout|UnknownHost|Connect)Exception|Connection reset|Read timed out' "$work/log"; then
    exit "${status[0]}"
  fi
  echo "::warning::Gradle download failed on attempt $attempt. Retrying in $((attempt * 10)) seconds."
  sleep "$((attempt * 10))"
done
