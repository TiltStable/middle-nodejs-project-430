install:
	npm ci

setup: install

build:
	rm -rf public/assets public/index.html
	mkdir -p public
	cp -R node_modules/@hexlet/js-flight-booking-frontend/dist/. public/

start:
	PORT=$${PORT:-8080} npm start

lint:
	npm run lint
	npm run typecheck

test:
	npm test -s

contract:
	npx tsp compile contract

.PHONY: install setup build start lint test contract
