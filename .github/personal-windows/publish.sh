#!/usr/bin/env bash
set -euo pipefail
[[ "$GITHUB_REPOSITORY" == EdwinZhanCN/Winc && "$GITHUB_REF" == refs/heads/dev ]]
[[ "$SOURCE_SHA" =~ ^[0-9a-f]{40}$ && "$MAC_TAG" =~ ^personal-macos-[1-9][0-9]*$ ]]
[[ "$WINDOWS_FEED_BRANCH" == personal-windows-feed ]]
tag="personal-windows-${SOURCE_VERSION}"
base="https://github.com/$GITHUB_REPOSITORY/releases"
raw="https://raw.githubusercontent.com/$GITHUB_REPOSITORY/$WINDOWS_FEED_BRANCH"
node policy/.github/personal-windows/channel.mjs verify dist "$SOURCE_VERSION"

# Do not publish against an unrelated or superseded personal release.
[[ "$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)" == "$MAC_TAG" ]]
[[ "$(gh api "repos/$GITHUB_REPOSITORY/commits/$MAC_TAG" --jq .sha)" == "$SOURCE_SHA" ]]
[[ "$(git -C feed branch --show-current)" == "$WINDOWS_FEED_BRANCH" ]]
if [[ -f feed/windows-version.txt ]]; then
  previous="$(cat feed/windows-version.txt)"
  [[ "$previous" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
  [[ "$(printf '%s\n%s\n' "$previous" "$SOURCE_VERSION" | sort -V | tail -1)" == "$SOURCE_VERSION" ]]
fi
cd policy
assets=(
  ../dist/Winc-personal-windows-x64-setup.exe
  ../dist/Winc-personal-windows-x64.msi
  ../dist/Winc-personal-windows-x64-portable.zip
  ../dist/appcast-windows.xml
)
names=( "${assets[@]##*/}" )
notes="Based on Winc v$SOURCE_VERSION, the same source as $MAC_TAG ($SOURCE_SHA). Includes custom file icons."
notes+=" NSIS (.exe) and MSI installs use this fork's signed Windows update feed; the portable ZIP is manual."
notes+=" No Windows Authenticode publisher certificate."
existing="$(gh release list -R "$GITHUB_REPOSITORY" --limit 100 --json tagName,isDraft \
  --jq ".[] | select(.tagName == \"$tag\") | .isDraft")"
case "$existing" in
  '')
    gh release create "$tag" "${assets[@]}" -R "$GITHUB_REPOSITORY" --target "$SOURCE_SHA" \
      --draft --latest=false --title "Winc Personal Windows x64 · $SOURCE_VERSION" --notes "$notes"
    gh release edit "$tag" -R "$GITHUB_REPOSITORY" --draft=false --latest=false
    ;;
  true)
    [[ "$(gh release view "$tag" -R "$GITHUB_REPOSITORY" --json targetCommitish --jq .targetCommitish)" == "$SOURCE_SHA" ]]
    gh release upload "$tag" "${assets[@]}" -R "$GITHUB_REPOSITORY" --clobber
    gh release edit "$tag" -R "$GITHUB_REPOSITORY" --draft=false --latest=false
    ;;
  false) ;; # Never overwrite a public release.
  *) exit 1 ;;
esac

# Read the public release without credentials. Do not touch the feed until every file is public.
[[ "$(gh api "repos/$GITHUB_REPOSITORY/commits/$tag" --jq .sha)" == "$SOURCE_SHA" ]]
[[ "$(gh api "repos/$GITHUB_REPOSITORY/releases/latest" --jq .tag_name)" =~ ^personal-macos-[1-9][0-9]*$ ]]
mkdir "$RUNNER_TEMP/public-windows"
for name in "${names[@]}"; do
  curl -fsSL --max-time 60 --retry 5 --retry-all-errors \
    "$base/download/$tag/$name" -o "$RUNNER_TEMP/public-windows/$name"
done
node .github/personal-windows/channel.mjs verify "$RUNNER_TEMP/public-windows" "$SOURCE_VERSION"
if [[ "$existing" != false ]]; then
  for name in "${names[@]}"; do cmp "../dist/$name" "$RUNNER_TEMP/public-windows/$name"; done
fi
cd ../feed
cp "$RUNNER_TEMP/public-windows/appcast-windows.xml" appcast-windows.xml
printf '%s\n' "$SOURCE_VERSION" > windows-version.txt
git add appcast-windows.xml windows-version.txt
if ! git diff --cached --quiet; then
  git -c user.name='github-actions[bot]' \
    -c user.email='41898282+github-actions[bot]@users.noreply.github.com' commit -m "Publish Windows update $SOURCE_VERSION"
  git push origin "HEAD:refs/heads/$WINDOWS_FEED_BRANCH"
fi
curl -fsSL --max-time 30 --retry 5 --retry-all-errors \
  "$raw/appcast-windows.xml?rev=$(git rev-parse HEAD)" -o "$RUNNER_TEMP/live-windows-feed.xml"
cmp appcast-windows.xml "$RUNNER_TEMP/live-windows-feed.xml"
printf 'Verified Windows installer release: %s/tag/%s\n' "$base" "$tag" >> "$GITHUB_STEP_SUMMARY"
