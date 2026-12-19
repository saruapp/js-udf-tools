module.exports = {
  testEnvironment: 'node',
  rootDir: '.',
  // CI (Node 18) ilk ts-jest derlemesi + gerçek DOCX üretimi 5 sn'yi aşabiliyor.
  testTimeout: 30000,
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': 'ts-jest',
  },
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
  collectCoverageFrom: ['src/**/*.ts'],
  coverageDirectory: 'coverage',
};
