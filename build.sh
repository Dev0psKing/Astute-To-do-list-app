#!/usr/bin/env bash
set -o errexit

npm ci
npm run build

pip install -r requirements.txt
python scripts/build_locales.py
python manage.py collectstatic --no-input
python manage.py migrate