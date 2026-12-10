// Compiled from contracts/BlockAttend.sol with solc 0.8.26 (optimizer on, 200 runs, evmVersion paris).
// Used by the Settings page to deploy a new attendance contract from the dashboard.
// If you change the .sol file, recompile it and replace the values below.

export const BLOCK_ATTEND_ABI = [
  {
    "inputs": [],
    "stateMutability": "nonpayable",
    "type": "constructor"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      },
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "name": "attendanceRecords",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "_student",
        "type": "address"
      }
    ],
    "name": "getAttendanceCount",
    "outputs": [
      {
        "internalType": "uint256",
        "name": "",
        "type": "uint256"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  },
  {
    "inputs": [
      {
        "internalType": "address",
        "name": "_student",
        "type": "address"
      }
    ],
    "name": "markAttendance",
    "outputs": [],
    "stateMutability": "nonpayable",
    "type": "function"
  },
  {
    "inputs": [],
    "name": "teacher",
    "outputs": [
      {
        "internalType": "address",
        "name": "",
        "type": "address"
      }
    ],
    "stateMutability": "view",
    "type": "function"
  }
] as const;

export const BLOCK_ATTEND_BYTECODE = "0x6080604052348015600f57600080fd5b50600080546001600160a01b03191633179055610238806100316000396000f3fe608060405234801561001057600080fd5b506004361061004c5760003560e01c806306364a8e14610051578063528929861461008d5780635bc8f04b146100a2578063b46bff89146100b5575b600080fd5b61007a61005f3660046101b6565b6001600160a01b031660009081526001602052604090205490565b6040519081526020015b60405180910390f35b6100a061009b3660046101b6565b6100e0565b005b61007a6100b03660046101d8565b610169565b6000546100c8906001600160a01b031681565b6040516001600160a01b039091168152602001610084565b6000546001600160a01b0316331461013e5760405162461bcd60e51b815260206004820152601860248201527f4f6e6c7920746561636865722063616e20646f20746869730000000000000000604482015260640160405180910390fd5b6001600160a01b03166000908152600160208181526040832080549283018155835290912042910155565b6001602052816000526040600020818154811061018557600080fd5b90600052602060002001600091509150505481565b80356001600160a01b03811681146101b157600080fd5b919050565b6000602082840312156101c857600080fd5b6101d18261019a565b9392505050565b600080604083850312156101eb57600080fd5b6101f48361019a565b94602093909301359350505056fea2646970667358221220c621e87e009baf89d901141ac0c0e6c052d5ae4406257f8fba4767087a829a9464736f6c634300081a0033";
