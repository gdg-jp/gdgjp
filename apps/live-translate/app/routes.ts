import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  index("routes/home.tsx"),
  route("display", "routes/display.tsx"),
  route("watch/:roomId", "routes/watch.$roomId.tsx"),
  route("signin", "routes/signin.tsx"),
  route("no-chapter", "routes/no-chapter.tsx"),
  route("api/auth/ephemeral-token", "routes/api.auth.ephemeral-token.ts"),
  route("api/auth/*", "routes/api.auth.$.ts"),
  route("api/rooms", "routes/api.rooms.ts"),
  route("api/rooms/:roomId", "routes/api.rooms.$roomId.ts"),
  route("auth/signout", "routes/auth.signout.ts"),
  route("dev/login", "routes/dev.login.ts"),
] satisfies RouteConfig;
