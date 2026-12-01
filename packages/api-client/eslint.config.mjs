import base from "@act/config/eslint";

export default [
  ...base,
  {
    ignores: ["src/generated/**"],
  },
];
