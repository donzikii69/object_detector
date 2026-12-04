module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Harus entri terakhir (syarat react-native-worklets / react-native-executorch).
    plugins: ['react-native-worklets/plugin'],
  };
};
