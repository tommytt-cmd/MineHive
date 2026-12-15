// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IDrandVerifier} from "./IDrandVerifier.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

interface ITreasury {
    function receiveVault() external payable;
}

contract GridMining is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;
    // ============ Constants ============

    uint256 public constant ROUND_DURATION = 60 seconds;
    uint256 public constant RESULT_DISPLAY_TIME = 11 seconds;
    uint256 public constant NEXT_ROUND_COUNTDOWN = 5 seconds;
    uint256 public constant MIN_DEPLOY = 0.0000025 ether;
    uint256 public constant GRID_SIZE = 25;

    uint256 public constant ADMIN_FEE_BPS = 100; // 1%
    uint256 public constant VAULT_FEE_BPS = 1000; // 10%
    uint256 public constant BPS_DENOMINATOR = 10000;
    uint256 public constant MINER_REWARD = 100e18;
    uint256 public constant JACKPOT_CONTRIBUTION = 10e18;
    uint256 public constant ROUND_TOKEN_BUDGET = MINER_REWARD + JACKPOT_CONTRIBUTION;
    uint256 public constant BEANPOT_CHANCE = 777;
    uint256 public constant LOW_FUNDING_THRESHOLD = 90 * 1440 * ROUND_TOKEN_BUDGET;

    // Immutable evmnet schedule/key verifier; no owner-controlled beacon replacement.
    uint256 public constant DRAND_GENESIS = 1727521075;
    uint256 public constant DRAND_PERIOD = 3;
    // Operational assumption: Target-chain inclusion/timestamp skew stays below this buffer.
    uint256 public constant BEACON_DELAY = 30 seconds;
    IDrandVerifier public immutable drandVerifier;
    mapping(uint64 => uint64) public roundBeacon;
    mapping(uint64 => uint256) public beaconTime;
    bytes32 public constant RANDOMNESS_DOMAIN = keccak256("HIVE_DRAND_EVMNET_V1");

    // ============ External Contracts ============

    IERC20 public bean;
    ITreasury public treasury;
    address public feeCollector;
    address public autoMiner;

    // ============ Board State ============

    uint64 public currentRoundId;
    bool public gameStarted;

    // ============ Round State ============

    struct Round {
        uint256 startTime;
        uint256 endTime;
        uint256[25] deployed; // ETH per block
        uint256 totalDeployed;
        uint256 totalWinnings; // After fees, for winners to claim
        uint256 winnersDeployed; // Amount on winning block
        uint8 winningBlock;
        address topMiner; // Legacy field: always address(0), proportional split
        uint256 topMinerReward; // BEAN reward amount
        uint256 beanpotAmount; // Beanpot payout if triggered
        uint256 beaconRound;
        uint256 topMinerSeed;
        bool settled;
        uint256 minerCount; // Number of unique deployers this round
    }

    struct FeeCalc {
        uint256 adminFee;
        uint256 vaultAmount;
        uint256 totalWinnings;
    }

    mapping(uint64 => Round) public rounds;

    // ============ Miner State ============

    struct Miner {
        uint256 deployedMask; // Bitmask of blocks deployed to
        uint256 amountPerBlock; // ETH per block
        bool checkpointed;
    }

    // roundId => user => Miner
    mapping(uint64 => mapping(address => Miner)) public miners;

    // Miner counts are retained for legacy round statistics.

    // ============ Global Rewards State ============

    uint256 public beanpotPool;

    // Reserved covers active funded rounds, jackpot, and settled claims (including rounding dust).
    uint256 public reservedHIVE;
    uint256 public totalETHLiability;
    mapping(uint64 => bool) public roundRewardsFunded;
    mapping(uint64 => bool) public randomnessReady;
    mapping(uint64 => uint256[3]) private roundRandomWords;
    mapping(address => uint256) public pendingAdminFees;
    mapping(address => uint256) public pendingVaultFees;
    mapping(address => uint256) public userUnclaimedBEAN;
    mapping(address => uint256) public userUnclaimedETH;
    mapping(address => uint64) public userLastRound;
    event RewardsFunded(address indexed funder, uint256 amount);
    event RoundRewardFunding(uint64 indexed roundId, bool funded);
    event RandomnessStored(uint64 indexed roundId, uint256 beaconRound);
    event ProtocolFeesWithdrawn(address indexed recipient, uint256 amount, bool vault);
    error FundingShortfall();
    error RandomnessNotReady();
    error RandomnessRecoveryDisabled();

    // ============ Events ============

    event GameStarted(uint64 indexed roundId, uint256 startTime, uint256 endTime);
    event Deployed(
        uint64 indexed roundId, address indexed user, uint256 amountPerBlock, uint256 blockMask, uint256 totalAmount
    );
    event BeaconCommitted(uint64 indexed roundId, uint64 beaconRound, uint256 publicationTime);
    event RoundSettled(
        uint64 indexed roundId,
        uint8 winningBlock,
        address topMiner,
        uint256 totalWinnings,
        uint256 topMinerReward,
        uint256 beanpotAmount,
        bool isSplit,
        uint256 topMinerSeed,
        uint256 winnersDeployed
    );
    event DeployedFor(
        uint64 indexed roundId,
        address indexed user,
        address indexed executor,
        uint256 amountPerBlock,
        uint256 blockMask,
        uint256 totalAmount
    );
    event AutoMinerUpdated(address indexed oldAutoMiner, address indexed newAutoMiner);
    event Checkpointed(uint64 indexed roundId, address indexed user, uint256 ethReward, uint256 beanReward);
    event ClaimedETH(address indexed user, uint256 amount);
    event ClaimedBEAN(address indexed user, uint256 minedBean, uint256 roastedBean, uint256 fee, uint256 net);

    // ============ Errors ============

    error GameNotStarted();
    error GameAlreadyStarted();
    error RoundNotActive();
    error RoundNotEnded();
    error RoundAlreadySettled();
    error RoundNotSettled();
    error AlreadyCheckpointed();
    error InvalidBlockId();
    error InsufficientDeployAmount();
    error NoBlocksSelected();
    error AlreadyDeployedThisRound();
    error NothingToClaim();
    error TransferFailed();
    error ZeroAddress();
    error BeaconNotDue();
    error BeaconAlreadySubmitted();
    error InvalidVerifier();
    error NotAutoMiner();

    // ============ Constructor ============

    constructor(address _drandVerifier, address _bean, address _treasury, address _feeCollector) Ownable(msg.sender) {
        if (_treasury == address(0)) revert ZeroAddress();
        if (_feeCollector == address(0)) revert ZeroAddress();
        if (_bean == address(0)) revert ZeroAddress();

        if (_drandVerifier.code.length == 0) revert InvalidVerifier();
        drandVerifier = IDrandVerifier(_drandVerifier);
        bean = IERC20(_bean);
        treasury = ITreasury(_treasury);
        feeCollector = _feeCollector;
    }

    // ============ Admin Functions ============

    function setFeeCollector(address _feeCollector) external onlyOwner {
        if (_feeCollector == address(0)) revert ZeroAddress();
        feeCollector = _feeCollector;
    }

    function setTreasury(address _treasury) external onlyOwner {
        if (_treasury == address(0)) revert ZeroAddress();
        treasury = ITreasury(_treasury);
    }

    function setAutoMiner(address _autoMiner) external onlyOwner {
        address old = autoMiner;
        autoMiner = _autoMiner;
        emit AutoMinerUpdated(old, _autoMiner);
    }

    function fundRewards(uint256 amount) external onlyOwner nonReentrant {
        if (amount == 0) revert NothingToClaim();
        uint256 beforeBalance = bean.balanceOf(address(this));
        bean.safeTransferFrom(msg.sender, address(this), amount);
        if (bean.balanceOf(address(this)) - beforeBalance != amount) revert FundingShortfall();
        emit RewardsFunded(msg.sender, amount);
    }

    function availableRewardFunding() public view returns (uint256) {
        uint256 balance = bean.balanceOf(address(this));
        return balance > reservedHIVE ? balance - reservedHIVE : 0;
    }

    function getFundingStatus() external view returns (uint256 available, uint256 runwayDays, bool lowFunding) {
        available = availableRewardFunding();
        runwayDays = available / (1440 * ROUND_TOKEN_BUDGET);
        lowFunding = available < LOW_FUNDING_THRESHOLD;
    }

    function _reserveRoundRewards(uint64 id) internal {
        bool funded = availableRewardFunding() >= ROUND_TOKEN_BUDGET;
        roundRewardsFunded[id] = funded;
        if (funded) reservedHIVE += ROUND_TOKEN_BUDGET;
        emit RoundRewardFunding(id, funded);
    }

    function _releaseRoundRewards(uint64 id) internal {
        if (roundRewardsFunded[id]) reservedHIVE -= ROUND_TOKEN_BUDGET;
    }

    function startFirstRound() external onlyOwner {
        if (gameStarted) revert GameAlreadyStarted();

        gameStarted = true;
        currentRoundId = 1;

        Round storage round = rounds[1];
        round.startTime = block.timestamp;
        round.endTime = block.timestamp + ROUND_DURATION;

        _commitBeacon(1);
        _reserveRoundRewards(1);
        emit GameStarted(1, round.startTime, round.endTime);
    }

    // ============ Core Game Functions ============

    /**
     * @notice Deploy ETH to selected blocks in the current round
     * @param blockIds Array of block IDs (0-24) to deploy to
     * @dev Deploys msg.value / blockIds.length to each selected block
     */
    function deploy(uint8[] calldata blockIds) external payable nonReentrant {
        if (!gameStarted) revert GameNotStarted();

        // Auto-checkpoint previous round
        _autoCheckpointPrevious(msg.sender);

        Round storage round = rounds[currentRoundId];

        // Check round is active
        if (block.timestamp < round.startTime || block.timestamp >= round.endTime) revert RoundNotActive();

        uint256 numBlocks = blockIds.length;
        if (numBlocks == 0) revert NoBlocksSelected();

        uint256 amountPerBlock = msg.value / numBlocks;
        if (amountPerBlock < MIN_DEPLOY) revert InsufficientDeployAmount();

        Miner storage miner = miners[currentRoundId][msg.sender];

        // One deploy per round
        if (miner.deployedMask != 0) revert AlreadyDeployedThisRound();

        // Count unique miners for round statistics

        round.minerCount++;

        uint256 blockMask;
        uint256 totalAmount;

        for (uint256 i; i < numBlocks;) {
            uint8 blockId = blockIds[i];
            if (blockId >= GRID_SIZE) revert InvalidBlockId();

            uint256 bit = 1 << blockId;
            if ((blockMask & bit) != 0) revert InvalidBlockId();
            blockMask |= bit;

            uint256 currentDeployed = round.deployed[blockId];
            round.deployed[blockId] = currentDeployed + amountPerBlock;

            unchecked {
                totalAmount += amountPerBlock;
                ++i;
            }
        }

        // Write miner state
        miner.deployedMask = blockMask;
        miner.amountPerBlock = amountPerBlock;

        round.totalDeployed += totalAmount;
        totalETHLiability += msg.value;

        // Track user's last played round
        userLastRound[msg.sender] = currentRoundId;
        userUnclaimedETH[msg.sender] += msg.value - totalAmount;

        emit Deployed(currentRoundId, msg.sender, amountPerBlock, blockMask, totalAmount);
    }

    /**
     * @notice Deploy ETH to selected blocks on behalf of a user (AutoMiner only)
     * @param user The address to credit deposits to
     * @param blockIds Array of block IDs (0-24) to deploy to
     * @dev Deploys msg.value / blockIds.length to each selected block
     */
    function deployFor(address user, uint8[] calldata blockIds) external payable nonReentrant {
        if (msg.sender != autoMiner) revert NotAutoMiner();
        if (user == address(0)) revert ZeroAddress();
        if (!gameStarted) revert GameNotStarted();

        // Auto-checkpoint previous round for the USER
        _autoCheckpointPrevious(user);

        Round storage round = rounds[currentRoundId];

        // Check round is active
        if (block.timestamp < round.startTime || block.timestamp >= round.endTime) revert RoundNotActive();

        uint256 numBlocks = blockIds.length;
        if (numBlocks == 0) revert NoBlocksSelected();

        uint256 amountPerBlock = msg.value / numBlocks;
        if (amountPerBlock < MIN_DEPLOY) revert InsufficientDeployAmount();

        // Use USER's miner state
        Miner storage miner = miners[currentRoundId][user];

        // One deploy per round
        if (miner.deployedMask != 0) revert AlreadyDeployedThisRound();

        // Count unique miners for round statistics

        round.minerCount++;

        uint256 blockMask;
        uint256 totalAmount;

        for (uint256 i; i < numBlocks;) {
            uint8 blockId = blockIds[i];
            if (blockId >= GRID_SIZE) revert InvalidBlockId();

            uint256 bit = 1 << blockId;
            if ((blockMask & bit) != 0) revert InvalidBlockId();
            blockMask |= bit;

            uint256 currentDeployed = round.deployed[blockId];
            round.deployed[blockId] = currentDeployed + amountPerBlock;

            unchecked {
                totalAmount += amountPerBlock;
                ++i;
            }
        }

        // Write miner state
        miner.deployedMask = blockMask;
        miner.amountPerBlock = amountPerBlock;

        round.totalDeployed += totalAmount;
        totalETHLiability += msg.value;

        // Track USER's last played round
        userLastRound[user] = currentRoundId;
        userUnclaimedETH[user] += msg.value - totalAmount;

        emit DeployedFor(currentRoundId, user, msg.sender, amountPerBlock, blockMask, totalAmount);
    }

    /// @notice Advance an empty round. Nonempty rounds await their precommitted beacon.
    function reset() external nonReentrant {
        if (!gameStarted) revert GameNotStarted();
        Round storage round = rounds[currentRoundId];
        if (block.timestamp < round.endTime) revert RoundNotEnded();
        if (round.settled) revert RoundAlreadySettled();
        if (round.totalDeployed == 0) {
            round.settled = true;
            _releaseRoundRewards(currentRoundId);
            _startNextRound();
        }
    }

    /// @notice Anyone may relay exactly the beacon fixed before the round opened.
    /// @dev Verification stores output only; settlement remains a separate transaction.
    function submitBeacon(uint64 roundId, bytes calldata signature) external nonReentrant {
        if (!gameStarted) revert GameNotStarted();
        if (roundId != currentRoundId) revert RoundNotActive();
        Round storage round = rounds[roundId];
        if (round.settled) revert RoundAlreadySettled();
        if (block.timestamp < beaconTime[roundId]) revert BeaconNotDue();
        if (randomnessReady[roundId]) revert BeaconAlreadySubmitted();
        bytes32 randomness = drandVerifier.verify(roundBeacon[roundId], signature);
        bytes32 seed = keccak256(
            abi.encode(RANDOMNESS_DOMAIN, block.chainid, address(this), roundId, roundBeacon[roundId], randomness)
        );
        roundRandomWords[roundId] = [
            uint256(keccak256(abi.encode(seed, uint256(0)))),
            uint256(0),
            uint256(keccak256(abi.encode(seed, uint256(2))))
        ];
        randomnessReady[roundId] = true;
        emit RandomnessStored(roundId, roundBeacon[roundId]);
    }

    function _commitBeacon(uint64 id) internal {
        // First evmnet publication at or after endTime + delay; round 1 is genesis.
        uint256 target = rounds[id].endTime + BEACON_DELAY;
        uint256 number = target > DRAND_GENESIS ? (target - DRAND_GENESIS + DRAND_PERIOD - 1) / DRAND_PERIOD + 1 : 1;
        require(number <= type(uint64).max, "Beacon round overflow");
        roundBeacon[id] = uint64(number);
        rounds[id].beaconRound = number;
        beaconTime[id] = DRAND_GENESIS + (number - 1) * DRAND_PERIOD;
        emit BeaconCommitted(id, uint64(number), beaconTime[id]);
    }

    function settleRound(uint64 roundId) external nonReentrant {
        if (roundId != currentRoundId) revert RoundNotActive();
        Round storage round = rounds[roundId];
        if (round.settled) revert RoundAlreadySettled();
        if (!randomnessReady[roundId]) revert RandomnessNotReady();
        uint256[3] memory words = roundRandomWords[roundId];
        uint8 winningBlock = uint8(words[0] % GRID_SIZE);
        round.winningBlock = winningBlock;
        round.winnersDeployed = round.deployed[winningBlock];
        if (round.winnersDeployed == 0) {
            _settleNoWinners(roundId, round, winningBlock);
            return;
        }
        FeeCalc memory fees = _calculateSettlementFees(round.totalDeployed, round.winnersDeployed);
        round.totalWinnings = fees.totalWinnings;
        _allocateRewards(roundId, round, words[2]);
        round.settled = true;
        pendingAdminFees[feeCollector] += fees.adminFee;
        pendingVaultFees[address(treasury)] += fees.vaultAmount;
        _startNextRound();
        emit RoundSettled(
            roundId,
            winningBlock,
            address(0),
            round.totalWinnings,
            round.topMinerReward,
            round.beanpotAmount,
            true,
            0,
            round.winnersDeployed
        );
    }

    function withdrawAdminFees() external nonReentrant {
        uint256 amount = pendingAdminFees[msg.sender];
        if (amount == 0) revert NothingToClaim();
        if (address(this).balance < totalETHLiability) revert FundingShortfall();
        pendingAdminFees[msg.sender] = 0;
        totalETHLiability -= amount;
        _safeTransferETH(msg.sender, amount);
        emit ProtocolFeesWithdrawn(msg.sender, amount, false);
    }

    function flushVaultFees(address recipient) external nonReentrant {
        uint256 amount = pendingVaultFees[recipient];
        if (amount == 0) revert NothingToClaim();
        if (address(this).balance < totalETHLiability) revert FundingShortfall();
        pendingVaultFees[recipient] = 0;
        totalETHLiability -= amount;
        ITreasury(recipient).receiveVault{value: amount}();
        emit ProtocolFeesWithdrawn(recipient, amount, true);
    }

    function _settleNoWinners(uint64 roundId, Round storage round, uint8 winningBlock) internal {
        uint256 adminFee = (round.totalDeployed * ADMIN_FEE_BPS) / BPS_DENOMINATOR;
        uint256 vaultAmount = round.totalDeployed - adminFee;

        round.settled = true;

        _releaseRoundRewards(roundId);
        pendingAdminFees[feeCollector] += adminFee;
        pendingVaultFees[address(treasury)] += vaultAmount;

        _startNextRound();

        emit RoundSettled(roundId, winningBlock, address(0), 0, 0, 0, false, 0, 0);
    }

    function _calculateSettlementFees(uint256 totalDeployed, uint256 winnersDeployed)
        internal
        pure
        returns (FeeCalc memory)
    {
        uint256 losersPool = totalDeployed - winnersDeployed;
        uint256 adminFee = (totalDeployed * ADMIN_FEE_BPS) / BPS_DENOMINATOR;
        uint256 losersAdminShare = (losersPool * ADMIN_FEE_BPS) / BPS_DENOMINATOR;
        uint256 losersAfterAdmin = losersPool - losersAdminShare;
        uint256 vaultAmount = (losersAfterAdmin * VAULT_FEE_BPS) / BPS_DENOMINATOR;
        uint256 totalWinnings = losersAfterAdmin - vaultAmount;

        return FeeCalc(adminFee, vaultAmount, totalWinnings);
    }

    function _allocateRewards(uint64 id, Round storage round, uint256 jackpotSeed) internal {
        // An unfunded round cannot spend tokens committed to earlier rounds.
        if (!roundRewardsFunded[id]) return;
        round.topMinerReward = MINER_REWARD;
        beanpotPool += JACKPOT_CONTRIBUTION;
        // The triggering round contributes before receiving the full pot.
        if (jackpotSeed % BEANPOT_CHANCE == 0) {
            round.beanpotAmount = beanpotPool;
            beanpotPool = 0;
        }
    }

    function _checkpoint(uint64 roundId, address user) internal {
        Round storage round = rounds[roundId];
        Miner storage miner = miners[roundId][user];

        // Skip if already checkpointed or round not settled
        if (miner.checkpointed || !round.settled) return;

        uint8 winningBlock = round.winningBlock;

        // Bitmask check
        uint256 userDeployed = (miner.deployedMask & (1 << winningBlock)) != 0 ? miner.amountPerBlock : 0;

        // If user didn't deploy to winning block, mark as checkpointed and return
        if (userDeployed == 0) {
            miner.checkpointed = true;
            emit Checkpointed(roundId, user, 0, 0);
            return;
        }

        uint256 winnersDeployed = round.winnersDeployed;

        // Calculate ETH rewards — proportional share of actual retained ETH
        uint256 ethReward;
        unchecked {
            uint256 claimablePool = _getClaimablePool(round.totalDeployed, winnersDeployed);
            ethReward = (claimablePool * userDeployed) / winnersDeployed;
        }

        // Calculate BEAN rewards
        uint256 beanReward;

        beanReward = (round.topMinerReward * userDeployed) / winnersDeployed;

        if (round.beanpotAmount != 0) {
            beanReward += (round.beanpotAmount * userDeployed) / winnersDeployed;
        }

        miner.checkpointed = true;

        // Conditional unclaimed updates
        if (ethReward != 0) {
            userUnclaimedETH[user] += ethReward;
        }
        if (beanReward != 0) {
            userUnclaimedBEAN[user] += beanReward;
        }

        emit Checkpointed(roundId, user, ethReward, beanReward);
    }

    /**
     * @notice Checkpoint rewards for a specific round
     * @param roundId The round to checkpoint
     */
    function checkpoint(uint64 roundId) external nonReentrant {
        _checkpoint(roundId, msg.sender);
    }

    function _autoCheckpointPrevious(address user) internal {
        uint64 lastRound = userLastRound[user];
        if (lastRound == 0) return;
        if (lastRound >= currentRoundId) return;

        _checkpoint(lastRound, user);
    }

    /**
     * @notice Claim accumulated ETH rewards
     */
    function claimETH() external nonReentrant {
        // Auto-checkpoint previous round
        _autoCheckpointPrevious(msg.sender);

        uint256 amount = userUnclaimedETH[msg.sender];
        if (amount == 0) revert NothingToClaim();

        if (address(this).balance < totalETHLiability) revert FundingShortfall();
        totalETHLiability -= amount;

        userUnclaimedETH[msg.sender] = 0;

        _safeTransferETH(msg.sender, amount);

        emit ClaimedETH(msg.sender, amount);
    }

    /**
     * @notice Claim funded HIVE rewards without a protocol claim fee
     */
    /// @notice Legacy ABI alias; all rewards are existing HIVE and have no claim fee.
    function claimBEAN() external nonReentrant {
        _claimHIVE(msg.sender);
    }

    function claimHIVE() external nonReentrant {
        _claimHIVE(msg.sender);
    }

    function _claimHIVE(address user) internal {
        _autoCheckpointPrevious(user);
        uint256 amount = userUnclaimedBEAN[user];
        if (amount == 0) revert NothingToClaim();
        if (bean.balanceOf(address(this)) < reservedHIVE) revert FundingShortfall();
        userUnclaimedBEAN[user] = 0;
        reservedHIVE -= amount;
        bean.safeTransfer(user, amount);
        emit ClaimedBEAN(user, amount, 0, 0, amount);
    }

    /// @notice Beacon commitments cannot be cancelled or rerolled.
    function emergencyResetRandomness() external pure {
        revert RandomnessRecoveryDisabled();
    }

    function _startNextRound() internal {
        currentRoundId += 1;

        Round storage nextRound = rounds[currentRoundId];
        // Funded results allow the reveal/winner/reset presentation before the
        // shared five-second countdown. Empty results only need a brief reset.
        uint256 resultTime = rounds[currentRoundId - 1].totalDeployed == 0 ? 1 seconds : RESULT_DISPLAY_TIME;
        nextRound.startTime = block.timestamp + resultTime + NEXT_ROUND_COUNTDOWN;
        nextRound.endTime = nextRound.startTime + ROUND_DURATION;

        _commitBeacon(currentRoundId);
        _reserveRoundRewards(currentRoundId);
        emit GameStarted(currentRoundId, nextRound.startTime, nextRound.endTime);
    }

    function _getClaimablePool(uint256 totalDeployed, uint256 winnersDeployed) internal pure returns (uint256) {
        uint256 adminFee = (totalDeployed * ADMIN_FEE_BPS) / BPS_DENOMINATOR;
        uint256 losersPool = totalDeployed - winnersDeployed;
        uint256 losersAdminShare = (losersPool * ADMIN_FEE_BPS) / BPS_DENOMINATOR;
        uint256 vaultAmount = ((losersPool - losersAdminShare) * VAULT_FEE_BPS) / BPS_DENOMINATOR;
        return totalDeployed - adminFee - vaultAmount;
    }

    function _safeTransferETH(address to, uint256 amount) internal {
        (bool success,) = to.call{value: amount}("");
        if (!success) revert TransferFailed();
    }

    // ============ View Functions ============

    function getRound(uint64 roundId)
        external
        view
        returns (
            uint256 startTime,
            uint256 endTime,
            uint256 totalDeployed,
            uint256 totalWinnings,
            uint8 winningBlock,
            address topMiner,
            uint256 topMinerReward,
            uint256 beanpotAmount,
            bool settled
        )
    {
        Round storage round = rounds[roundId];
        return (
            round.startTime,
            round.endTime,
            round.totalDeployed,
            round.totalWinnings,
            round.winningBlock,
            round.topMiner,
            round.topMinerReward,
            round.beanpotAmount,
            round.settled
        );
    }

    function getRoundDeployed(uint64 roundId) external view returns (uint256[25] memory) {
        return rounds[roundId].deployed;
    }

    function getMinerInfo(uint64 roundId, address user)
        external
        view
        returns (uint256 deployedMask, uint256 amountPerBlock, bool checkpointed)
    {
        Miner storage miner = miners[roundId][user];
        return (miner.deployedMask, miner.amountPerBlock, miner.checkpointed);
    }

    function getPendingETH(address user) external view returns (uint256) {
        return userUnclaimedETH[user];
    }

    function getPendingBEAN(address user) external view returns (uint256 gross, uint256 fee, uint256 net) {
        (gross,) = _pendingRewards(user);
        return (gross, 0, gross);
    }

    function _pendingRewards(address user) internal view returns (uint256 hive, uint256 eth) {
        hive = userUnclaimedBEAN[user];
        eth = userUnclaimedETH[user];
        uint64 id = userLastRound[user];
        Round storage round = rounds[id];
        Miner storage miner = miners[id][user];
        if (id == 0 || !round.settled || miner.checkpointed || round.winnersDeployed == 0) return (hive, eth);
        if ((miner.deployedMask & (1 << round.winningBlock)) == 0) return (hive, eth);
        uint256 stake = miner.amountPerBlock;
        hive += (round.topMinerReward * stake) / round.winnersDeployed;
        hive += (round.beanpotAmount * stake) / round.winnersDeployed;
        eth += (_getClaimablePool(round.totalDeployed, round.winnersDeployed) * stake) / round.winnersDeployed;
    }

    /// @notice Legacy view layout retained; roasted rewards are always zero.
    function getTotalPendingRewards(address user)
        external
        view
        returns (
            uint256 pendingETH,
            uint256 pendingUnroastedBEAN,
            uint256 pendingRoastedBEAN,
            uint64 uncheckpointedRound
        )
    {
        (pendingUnroastedBEAN, pendingETH) = _pendingRewards(user);
        uint64 id = userLastRound[user];
        if (id != 0 && rounds[id].settled && !miners[id][user].checkpointed) uncheckpointedRound = id;
        pendingRoastedBEAN = 0;
    }

    function getCurrentRoundInfo()
        external
        view
        returns (
            uint64 roundId,
            uint256 startTime,
            uint256 endTime,
            uint256 totalDeployed,
            uint256 timeRemaining,
            bool isActive
        )
    {
        Round storage round = rounds[currentRoundId];

        roundId = currentRoundId;
        startTime = round.startTime;
        endTime = round.endTime;
        totalDeployed = round.totalDeployed;
        timeRemaining = block.timestamp < round.startTime ? ROUND_DURATION : block.timestamp >= round.endTime ? 0 : round.endTime - block.timestamp;
        isActive = gameStarted && block.timestamp >= round.startTime && block.timestamp < round.endTime && !round.settled;
    }

    // ============ Receive ============

    receive() external payable {}
}
