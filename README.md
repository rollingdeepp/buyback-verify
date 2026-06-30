# Buyback Verify

Token buyback verification and attestation on GenLayer.

- **App**: https://rollingdeepp.github.io/buyback-verify/
- **Network**: GenLayer Studionet

## Overview

Decentralized verification system for token buyback programs. The contract validates buyback transactions, verifies burn/treasury transfers, and maintains transparent records of all buyback activities.

## Features

- Buyback transaction verification
- Burn address validation
- Treasury transfer tracking
- Real-time attestation
- Historical buyback records
- Multi-token support

## Structure

- `backend/` - GenLayer smart contract (buyback-verify.py)
- `frontend/` - React + TypeScript + Vite

## Develop

```bash
cd frontend
npm install
npm run dev
```

## Deploy

Automatically deployed to GitHub Pages via GitHub Actions.
