import fs from 'node:fs';
import path from 'node:path';
import solc from 'solc';

const APP_DIR = path.resolve(import.meta.dirname, '..');
const SOL_PATH = path.join(APP_DIR, 'contracts', 'AgenticEquityPolicyVault.sol');
const OUT_PATH = path.join(APP_DIR, 'contracts', 'AgenticEquityPolicyVault.compiled.json');

const source = fs.readFileSync(SOL_PATH, 'utf8');
const input = {
  language: 'Solidity',
  sources: {
    'AgenticEquityPolicyVault.sol': { content: source },
  },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode.object'],
      },
    },
  },
};

const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter((e) => e.severity === 'error');
if (errors.length > 0) {
  console.error(JSON.stringify(errors, null, 2));
  process.exit(1);
}

const compiled = output.contracts['AgenticEquityPolicyVault.sol']['AgenticEquityPolicyVault'];
const artifact = {
  contractName: 'AgenticEquityPolicyVault',
  compilerVersion: solc.version(),
  abi: compiled.abi,
  bytecode: `0x${compiled.evm.bytecode.object}`,
  bytecodeBytes: compiled.evm.bytecode.object.length / 2,
};

fs.writeFileSync(OUT_PATH, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
console.log(
  JSON.stringify({
    ok: true,
    contractName: artifact.contractName,
    compilerVersion: artifact.compilerVersion,
    bytecodeBytes: artifact.bytecodeBytes,
  }),
);
