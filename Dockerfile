# School-hosted classroom. Auth and shared progress are managed by Supabase.
FROM node:22-bookworm-slim AS browser
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM python:3.14-slim-trixie
WORKDIR /app
RUN groupadd --gid 10001 app && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin app
COPY classroom_server.py ./
COPY classroom ./public/classroom/
COPY design/teacher-preview ./public/teacher-preview/
COPY design/teacher-preview/style.css ./public/classroom/style.css
COPY data/academic_words.json ./public/classroom/academic_words.json
COPY data/academic_words.json ./public/teacher-preview/academic_words.json
COPY --from=browser /build/node_modules/@supabase/supabase-js/dist/umd/supabase.js ./public/classroom/supabase.js
COPY demo ./demo/
COPY scripts/build_demo.py ./scripts/build_demo.py
COPY scripts/build_classroom_deck.py ./scripts/build_classroom_deck.py
COPY scripts/compress_public.py ./scripts/compress_public.py
RUN python scripts/build_classroom_deck.py --source public/classroom/academic_words.json --output public/classroom/academic_words.json
RUN python scripts/build_demo.py --classroom-dir public/classroom --output public/demo
RUN python scripts/compress_public.py --directory public/classroom && python scripts/compress_public.py --directory public/demo
USER app
EXPOSE 8080
CMD ["python", "classroom_server.py"]
