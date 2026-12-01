const { expect } = require('chai');
const { ethers } = require('hardhat');

describe('Gacha DApp 合約（計劃書第 7–10 章）', function () {
  async function deploy() {
    const [admin, player, other] = await ethers.getSigners();
    const USDT = await ethers.getContractFactory('TestUSDT');
    const usdt = await USDT.deploy();
    const Collection = await ethers.getContractFactory('Collection');
    const collection = await Collection.deploy();
    const PoolManager = await ethers.getContractFactory('PoolManager');
    const poolManager = await PoolManager.deploy();
    const MockRandomness = await ethers.getContractFactory('MockRandomness');
    const mockRandomness = await MockRandomness.deploy();
    const GameEngine = await ethers.getContractFactory('GameEngine');
    const gameEngine = await GameEngine.deploy(await usdt.getAddress(), await collection.getAddress(), await poolManager.getAddress(), await mockRandomness.getAddress());
    const BuybackVault = await ethers.getContractFactory('BuybackVault');
    const buybackVault = await BuybackVault.deploy(await usdt.getAddress(), await collection.getAddress(), await gameEngine.getAddress());
    const Treasury = await ethers.getContractFactory('Treasury');
    const treasury = await Treasury.deploy(await usdt.getAddress(), admin.address);
    const Redemption = await ethers.getContractFactory('Redemption');
    const redemption = await Redemption.deploy(await collection.getAddress());

    // 角色授權
    const MINTER = await collection.MINTER_ROLE();
    const BURNER = await collection.BURNER_ROLE();
    await collection.grantRole(MINTER, await gameEngine.getAddress());
    await collection.grantRole(BURNER, await buybackVault.getAddress());
    await collection.grantRole(BURNER, await redemption.getAddress());
    await mockRandomness.setEngine(await gameEngine.getAddress());
    await gameEngine.setBuybackVault(await buybackVault.getAddress());

    // 測試幣：玩家 1000 USDT，金庫 100000 USDT
    await usdt.mint(player.address, 1000n * 10n ** 6n);
    await usdt.mint(await buybackVault.getAddress(), 100000n * 10n ** 6n);
    await usdt.connect(player).approve(await gameEngine.getAddress(), 1000n * 10n ** 6n);

    // 建池 + 鎖池
    const now = (await ethers.provider.getBlock('latest')).timestamp;
    const root = '0x' + '11'.repeat(32);
    await poolManager.createPool('pool-1', root, 10n * 10n ** 6n, now - 100, now + 86400);
    await poolManager.lockPool('pool-1');

    return { admin, player, other, usdt, collection, poolManager, gameEngine, buybackVault, treasury, redemption, mockRandomness };
  }

  it('鎖池後不可再改：重複 lock 會 revert，且沒有改價函數', async function () {
    const { poolManager } = await deploy();
    await expect(poolManager.lockPool('pool-1')).to.be.revertedWith('already locked');
    const pool = await poolManager.pools('pool-1');
    expect(pool.locked).to.equal(true);
  });

  it('開局 → VRF 揭曉 → 鑄 NFT 進託管（GameEngine 持有）', async function () {
    const { player, gameEngine, collection } = await deploy();
    const seedHash = ethers.keccak256(ethers.toUtf8Bytes('seed-1'));
    await expect(gameEngine.connect(player).play('pool-1', 10n * 10n ** 6n, seedHash))
      .to.emit(gameEngine, 'PlayFulfilled');
    const play = await gameEngine.plays(1);
    expect(play.fulfilled).to.equal(true);
    expect(play.tokenId).to.equal(1);
    expect(await collection.ownerOf(1)).to.equal(await gameEngine.getAddress());
  });

  it('72h 內賣回：燒 NFT、USDT 回到玩家', async function () {
    const { player, usdt, gameEngine, buybackVault, mockRandomness } = await deploy();
    await mockRandomness.setForcedRandom(50); // 50%100=50 → R（回購 5）
    const seedHash = ethers.keccak256(ethers.toUtf8Bytes('seed-2'));
    await gameEngine.connect(player).play('pool-1', 10n * 10n ** 6n, seedHash);
    const play = await gameEngine.plays(1);
    const before = await usdt.balanceOf(player.address);
    await expect(buybackVault.connect(player).sellBack(play.tokenId)).to.emit(buybackVault, 'SoldBack');
    const after = await usdt.balanceOf(player.address);
    expect(after).to.be.gt(before);
  });

  it('72h 後賣回失敗，expireRelease 把 NFT 轉給玩家', async function () {
    const { player, gameEngine, buybackVault, collection } = await deploy();
    const seedHash = ethers.keccak256(ethers.toUtf8Bytes('seed-3'));
    await gameEngine.connect(player).play('pool-1', 10n * 10n ** 6n, seedHash);
    const play = await gameEngine.plays(1);
    await ethers.provider.send('evm_increaseTime', [73 * 3600]);
    await ethers.provider.send('evm_mine', []);
    await expect(buybackVault.connect(player).sellBack(play.tokenId)).to.be.revertedWith('window closed');
    await expect(buybackVault.connect(player).expireRelease(play.tokenId)).to.emit(buybackVault, 'Released');
    expect(await collection.ownerOf(play.tokenId)).to.equal(player.address);
  });

  it('非管理員不能暫停卡池；重複賣回會失敗', async function () {
    const { other, poolManager, player, gameEngine, buybackVault, mockRandomness } = await deploy();
    await expect(poolManager.connect(other).pausePool('pool-1')).to.be.reverted;
    await mockRandomness.setForcedRandom(85); // 85%100=85 → SSR（回購 20）
    const seedHash = ethers.keccak256(ethers.toUtf8Bytes('seed-4'));
    await gameEngine.connect(player).play('pool-1', 10n * 10n ** 6n, seedHash);
    const play = await gameEngine.plays(1);
    const tokenId = play.tokenId;
    await buybackVault.connect(player).sellBack(tokenId);
    await expect(buybackVault.connect(player).sellBack(tokenId)).to.be.reverted;
  });

  it('金庫分流比例必須加總 100', async function () {
    const { treasury } = await deploy();
    await expect(treasury.setShares(70, 20, 5)).to.be.revertedWith('shares must sum 100');
  });
});
