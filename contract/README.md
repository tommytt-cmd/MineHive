# HIVE contract deployment

Choose the deployment path that matches your token:

- **HIVE already launched on Launchpad:** follow [Use a Launchpad-issued HIVE token](docs/LAUNCHPAD-HIVE.md). This reuses the existing token and hooked pool, then deploys and funds MineHive on the same chain.
- **Isolated development with mock assets:** follow [the Forge-only deployment guide](docs/FORGE-DEPLOYMENT.md) from step 1.

Both paths publish frontend/keeper addresses and use `HIVE_CHAIN_ID` and
`HIVE_RPC_URL` for network selection. Checking `cast code` and `totalSupply()`
only inspects a token; it does not configure MineHive to use it.

[The EVM network guide](docs/EVM-NETWORKS.md) explains chain requirements and
the optional Python wrapper. Python is not required for contract deployment.

## Earlier Elysium script workflow

The historical walkthrough below is specific to the earlier Elysium deployment
and its interrupted broadcasts. For a fresh deployment, use the Forge-only guide
above rather than mixing the two workflows.

You can create a fresh testnet deployment while reusing the existing **Uniswap PoolManager**. Redeploying gives you new instances; old balances, claims and staking positions remain on the old contracts.

The current source includes the **five-second “Next in” countdown**, but the **drand buffer is still 30 seconds**. The five-second drand version was only tested locally.

Follow these steps in order. These commands are for you to run locally; I haven’t broadcast anything.

1. **Stop the old keeper and load your configuration**

   Stop the Railway keeper service before deploying, especially because your manual commands and keeper use the same signing wallet.

   ```bash
   cd /root/web3_projects/MineHive/contract
   export PATH=/root/.foundry/bin:$PATH

   set -a
   source .env
   set +a

   cast chain-id --rpc-url "$HIVE_RPC_URL"
   cast wallet address --account evm-testnet
   cast balance "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
   ```

   The chain ID must be **99801**, and the wallet address must match `DEPLOYER_ADDRESS`. Keep the old deployment addresses and receipts so old claims remain accessible.

2. **Build and run the local contract checks**

   ```bash
   forge build
   forge test --no-match-contract 'Testnet.*ForkTest'
   ```

   Continue only after the tests pass.

3. **Deploy a fresh mock HIVE token**

   Your `.env` currently points to `0x73eF02F7A3725de51573280D83dc3f0e57aB2764`. If that is already your intended fresh token, skip this step.

   Otherwise, make the deployer the test-token recipient:

   ```bash
   export TEST_TOKEN_RECIPIENT="$DEPLOYER_ADDRESS"

   # Simulate first.
   forge script script/DeployLaunchpadMock.s.sol:DeployLaunchpadMock \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv

   # Deploy after the simulation succeeds.
   forge script script/DeployLaunchpadMock.s.sol:DeployLaunchpadMock \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" \
     --account evm-testnet --broadcast --slow -vvv
   ```

   After confirming the receipt, enter the new token address:

   ```bash
   read -r -p "Confirmed new HIVE token address: " HIVE_TOKEN_ADDRESS
   export HIVE_TOKEN_ADDRESS

   cast code "$HIVE_TOKEN_ADDRESS" --rpc-url "$HIVE_RPC_URL"
   cast call "$HIVE_TOKEN_ADDRESS" 'totalSupply()(uint256)' \
     --rpc-url "$HIVE_RPC_URL"
   ```

   Supply should be `1000000000000000000000000000`—one billion tokens with 18 decimals. Save the confirmed address in `.env`.

4. **Create and seed the fresh pool, and deploy its mock oracle**

   Use a **new token** for this fresh pool. The script rejects a pool that is already initialized.

   Your current `POOL_LIQUIDITY=10000000000000000000` exceeds the configured seed limits. For this small test pool, use:

   ```bash
   export POOL_LIQUIDITY=100000000000000000
   ```

   Keep the existing fee, tick range, initial price and seed caps. Update this liquidity value in `.env` too.

   ```bash
   # Simulate and confirm the seed fits your balances and limits.
   forge script script/DeployTestnetPool.s.sol:DeployTestnetPool \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv

   # Deploy and seed.
   forge script script/DeployTestnetPool.s.sol:DeployTestnetPool \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" \
     --account evm-testnet --broadcast --slow -vvv
   ```

   Record both printed addresses: **Liquidity provider** and **MOCK price oracle**. After confirming receipts:

   ```bash
   read -r -p "Confirmed new mock oracle address: " PRICE_ORACLE_ADDRESS
   export PRICE_ORACLE_ADDRESS
   ```

   Save the oracle address in `.env`. This oracle supplies test prices; it is not a live market oracle.

5. **Archive the old manifest, then deploy the protocol**

   ```bash
   HIVE_REDEPLOY_ARCHIVE="deployments/archive/$(date -u +%Y%m%dT%H%M%SZ)"
   mkdir -p "$HIVE_REDEPLOY_ARCHIVE"

   if [ -f deployments/99801.json ]; then
     mv deployments/99801.json "$HIVE_REDEPLOY_ARCHIVE/previous-99801.json"
   fi

   # Simulate.
   forge script script/DeployProtocol.s.sol:DeployProtocol \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" -vvv
   ```

   **The simulation creates a manifest too.** Move that simulated manifest before broadcasting:

   ```bash
   mv deployments/99801.json "$HIVE_REDEPLOY_ARCHIVE/simulation-99801.json"

   forge script script/DeployProtocol.s.sol:DeployProtocol \
     --rpc-url "$HIVE_RPC_URL" --sender "$DEPLOYER_ADDRESS" \
     --account evm-testnet --broadcast --slow -vvv
   ```

   This deploys and wires:

   - DrandVerifier
   - Treasury
   - Staking
   - GridMining
   - AutoMiner

   It does **not** fund rewards, configure Treasury’s pool or start rounds. If broadcast partially fails, inspect the successful transactions before retrying.

6. **Load the new addresses and verify wiring**

   Run this only after all deployment receipts succeed:

   ```bash
   export MINING="$(python3 -c 'import json; print(json.load(open("deployments/99801.json"))["mining"])')"
   export TREASURY="$(python3 -c 'import json; print(json.load(open("deployments/99801.json"))["treasury"])')"
   export STAKING="$(python3 -c 'import json; print(json.load(open("deployments/99801.json"))["staking"])')"
   export AUTO="$(python3 -c 'import json; print(json.load(open("deployments/99801.json"))["autoMiner"])')"

   cast call "$MINING" 'owner()(address)' --rpc-url "$HIVE_RPC_URL"
   cast call "$MINING" 'autoMiner()(address)' --rpc-url "$HIVE_RPC_URL"
   cast call "$TREASURY" 'gridMining()(address)' --rpc-url "$HIVE_RPC_URL"
   cast call "$TREASURY" 'staking()(address)' --rpc-url "$HIVE_RPC_URL"
   cast call "$AUTO" 'gridMining()(address)' --rpc-url "$HIVE_RPC_URL"

   cast call "$MINING" 'BEACON_DELAY()(uint256)' --rpc-url "$HIVE_RPC_URL"
   cast call "$MINING" 'NEXT_ROUND_COUNTDOWN()(uint256)' --rpc-url "$HIVE_RPC_URL"
   ```

   Check that the addresses match the new deployment. The final two outputs should be **30** and **5**.

7. **Configure Treasury and fund mining rewards**

   ```bash
   cast send "$TREASURY" 'setPoolConfig(uint24,int24,address)' \
     "$POOL_FEE_PIPS" "$POOL_TICK_SPACING" \
     0x0000000000000000000000000000000000000000 \
     --rpc-url "$HIVE_RPC_URL" --account evm-testnet

   # Approve and deposit 100 million mock HIVE.
   cast send "$HIVE_TOKEN_ADDRESS" 'approve(address,uint256)' \
     "$MINING" 100000000000000000000000000 \
     --rpc-url "$HIVE_RPC_URL" --account evm-testnet

   cast send "$MINING" 'fundRewards(uint256)' \
     100000000000000000000000000 \
     --rpc-url "$HIVE_RPC_URL" --account evm-testnet

   cast call "$MINING" 'availableRewardFunding()(uint256)' \
     --rpc-url "$HIVE_RPC_URL"
   ```

   Available funding should now be **100 million mock HIVE**.

8. **Update the frontend and keeper before activation**

   The frontend now reads `src/lib/deployments.json`, and the keeper reads `keeper/deployments/registry.json`. Publish a verified manifest using step 14 of the Forge-only guide with the confirmed addresses and the correct mock/real asset variables; do not replace addresses directly in `chain.ts`.

   Then build and redeploy the frontend:

   ```bash
   cd /root/web3_projects/MineHive
   npm run build
   ```

   In Railway, update:

   ```dotenv
   HIVE_MINING_ADDRESS=<new GridMining>
   HIVE_AUTOMINER_ADDRESS=<new AutoMiner>
   HIVE_TREASURY_ADDRESS=<new Treasury>
   HIVE_KEEPER_EXECUTE=false
   ```

   Keep your RPC/WSS and signer configuration. Verify the keeper starts against the new contracts before enabling execution. Run only one executing keeper.

9. **Start the first round, enter a test, then enable the keeper**

   Return to the same contract terminal where the new address variables are exported:

   ```bash
   cd /root/web3_projects/MineHive/contract

   cast send "$MINING" 'startFirstRound()' \
     --rpc-url "$HIVE_RPC_URL" --account evm-testnet
   ```

   Enter this test within the 60-second betting window:

   ```bash
   cast send "$MINING" 'deploy(uint8[])' \
     '[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24]' \
     --value 0.000125ether \
     --rpc-url "$HIVE_RPC_URL" --account evm-testnet
   ```

   After that receipt succeeds, set Railway’s `HIVE_KEEPER_EXECUTE=true` and redeploy/restart the keeper. Check for beacon submission, settlement and the next-round transition. This order avoids manual deployment transactions competing with the keeper’s nonce.

   Once settled, pause the keeper before manual claims if both use the same wallet. Check pending rewards first:

   ```bash
   cast call "$MINING" \
     'getTotalPendingRewards(address)(uint256,uint256,uint256,uint64)' \
     "$DEPLOYER_ADDRESS" --rpc-url "$HIVE_RPC_URL"
   ```

   Claim positive amounts using `claimHIVE()` and `claimETH()`, then restart the keeper. Staking, buyback and AutoMiner checks follow in the existing testnet runbooks, using the **new addresses**.

One existing configuration issue needs attention: [the Railway keeper template](/root/web3_projects/MineHive/keeper/deploy/railway/keeper.env.example) contains signing credentials. Keep them in sealed Railway variables rather than tracked templates; rotate the affected signing credentials before reusing that account for anything valuable.
