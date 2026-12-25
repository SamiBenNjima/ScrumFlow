FROM node:24-alpine AS build
WORKDIR /build
COPY frontend/package*.json frontend/
RUN npm --prefix frontend ci
COPY contracts contracts
COPY frontend frontend
RUN npm --prefix frontend run build

FROM nginx:alpine
COPY infra/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /build/frontend/dist /usr/share/nginx/html
