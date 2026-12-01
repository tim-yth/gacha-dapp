const { ethers } = require('hardhat');

async function main() {
  // BSC Testnet 部署（計劃書第 17 章 Phase 1）。不要用真錢、不要部署主網。
  // 必要環境變數：PRIVATE_KEY、BSC_TESTNET_RPC、USDT_TESTNET（BSC Testnet USDT 地址）
  // VRF：先在 Chainlink 訂閱管理頁建訂閱、儲值 LINK、記下 subscriptionId / keyHash / coordinator。
  const [deployer] = await ethers.getSigners();
  console.log('Deployer:', deployer.address);

  const usdtAddr = process.env.USDT_TESTNET || '';
  const vrfCoordinator = process.env.VRF_COORDINATOR || '';
  const subscriptionId = process.env.VRF_SUBSCRIPTION_ID || '0';
  const keyHash = process.env.VRF_KEY_HASH || '';
  if (!usdtAddr || !vrfCoordinator || !keyHash) {
    throw new Error('缺少 USDT_TESTNET / VRF_COORDINATOR / VRF_KEY_HASH（見 contracts/DEPLOY.md）');
  }

  const Collection = await ethers.getContractFactory('Collection');
  const collection = await Collection.deploy();
  await collection.waitForDeployment();
  console.log('Collection:', await collection.getAddress());

  const PoolManager = await ethers.getContractFactory('PoolManager');
  const poolManager = await PoolManager.deploy();
  await poolManager.waitForDeployment();
  console.log('PoolManager:', await poolManager.getAddress());

  // 先部署 MockRandomness 佔位，VRF Adapter 部署後再把 GameEngine 的 provider 換掉。
  const MockRandomness = await ethers.getContractFactory('MockRandomness');
  const mock = await MockRandomness.deploy();
  await mock.waitForDeployment();

  const GameEngine = await ethers.getContractFactory('GameEngine');
  const gameEngine = await GameEngine.deploy(usdtAddr, await collection.getAddress(), await poolManager.getAddress(), await mock.getAddress());
  await gameEngine.waitForDeployment();
  console.log('GameEngine:', await gameEngine.getAddress());

  const BuybackVault = await ethers.getContractFactory('BuybackVault');
  const buybackVault = await BuybackVault.deploy(usdtAddr, await collection.getAddress(), await gameEngine.getAddress());
  await buybackVault.waitForDeployment();
  console.log('BuybackVault:', await buybackVault.getAddress());

  const Treasury = await ethers.getContractFactory('Treasury');
  const treasury = await Treasury.deploy(usdtAddr, deployer.address);
  await treasury.waitForDeployment();
  console.log('Treasury:', await treasury.getAddress());

  const Redemption = await ethers.getContractFactory('Redemption');
  const redemption = await Redemption.deploy(await collection.getAddress());
  await redemption.waitForDeployment();
  console.log('Redemption:', await redemption.getAddress());

  const VRFAdapter = await ethers.getContractFactory('ChainlinkVRFAdapter');
  const adapter = await VRFAdapter.deploy(vrfCoordinator, subscriptionId, keyHash, await gameEngine.getAddress());
  await adapter.waitForDeployment();
  console.log('ChainlinkVRFAdapter:', await adapter.getAddress());

  // 角色授權
  await collection.grantRole(await collection.MINTER_ROLE(), await gameEngine.getAddress());
  await collection.grantRole(await collection.BURNER_ROLE(), await buybackVault.getAddress());
  await collection.grantRole(await collection.BURNER_ROLE(), await redemption.getAddress());
  await mock.setEngine(await gameEngine.getAddress());
  await gameEngine.setBuybackVault(await buybackVault.getAddress());
  await gameEngine.setRandomnessProvider(await adapter.getAddress());
  console.log('角色授權完成。下一步：把 ChainlinkVRFAdapter 加為 VRF 訂閱的 consumer，再跑冒煙測試（開局 → 抽卡 → 賣回 → 保留領 NFT）。');
}

main().catch((e) => { console.error(e); process.exitCode = 1; });
