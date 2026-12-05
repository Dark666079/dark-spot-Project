export default [
  {
    ignores: ["node_modules/**", "qa-reports/**", "coverage/**"],
  },
  {
    files: ["server/**/*.js", "public/**/*.js", "tools/qa/**/*.cjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: {
        console: "readonly",
        process: "readonly",
        Buffer: "readonly",
        require: "readonly",
        module: "readonly",
        __dirname: "readonly",
        fetch: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        WebSocket: "readonly",
        document: "readonly",
        navigator: "readonly",
        location: "readonly",
        window: "readonly",
        RTCPeerConnection: "readonly",
        MediaStream: "readonly",
      },
    },
    rules: {
      "no-undef": "error",
      "no-unreachable": "error",
      "no-dupe-keys": "error",
      "no-constant-condition": "error",
      "eqeqeq": ["error", "always"],
    },
  },
];
