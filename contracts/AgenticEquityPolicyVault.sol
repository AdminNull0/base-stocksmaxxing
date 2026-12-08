// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title AgenticEquityPolicyVault
 * @notice Policy-bounded tokenized equity rebalance vault for Base Sepolia (Chain ID 84532).
 * Enforces max single-ticker concentration, drift band gating, daily turnover caps,
 * drawdown circuit breakers, and explicit non-US jurisdiction compliance.
 */
contract AgenticEquityPolicyVault {
    error Unauthorized();
    error USJurisdictionProhibited();
    error CircuitBreakerActive();
    error WeightSumMismatch(uint256 actualBps);
    error SingleWeightExceeded(uint256 weightBps, uint256 maxBps);
    error TurnoverCapExceeded(uint256 turnoverBps, uint256 capBps);
    error DriftBelowThreshold(uint256 maxDriftBps, uint256 thresholdBps);
    error AlreadyExecuted();
    error ReentrancyBlocked();

    struct PolicyBounds {
        uint16 maxSingleWeightBps;
        uint16 driftThresholdBps;
        uint16 dailyTurnoverCapBps;
        uint16 drawdownPauseBps;
        bool nonUsOnly;
    }

    struct RebalanceProposal {
        bytes32 proposalId;
        bytes32 quoteDigest;
        bytes32 attestationDigest;
        uint16 maxObservedDriftBps;
        uint16 proposedTurnoverBps;
        uint64 proposedAt;
        bool executed;
    }

    address public immutable owner;
    address public agentOperator;
    bool public circuitBreakerPaused;
    uint256 private lockState = 1;

    PolicyBounds public policy;
    bytes32[] public equitySymbols;
    mapping(bytes32 => uint16) public targetWeightBps;
    mapping(bytes32 => RebalanceProposal) public proposals;

    event PolicyUpdated(
        uint16 maxSingleWeightBps,
        uint16 driftThresholdBps,
        uint16 dailyTurnoverCapBps,
        uint16 drawdownPauseBps
    );
    event RebalanceProposed(
        bytes32 indexed proposalId,
        bytes32 quoteDigest,
        uint16 maxObservedDriftBps,
        uint16 proposedTurnoverBps
    );
    event RebalanceExecuted(bytes32 indexed proposalId, uint64 executedAt);
    event CircuitBreakerTriggered(address indexed caller, uint16 drawdownBps);
    event CircuitBreakerReset(address indexed caller);

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyOperatorOrOwner() {
        if (msg.sender != owner && msg.sender != agentOperator) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (lockState != 1) revert ReentrancyBlocked();
        lockState = 2;
        _;
        lockState = 1;
    }

    constructor(
        address initialOperator,
        bytes32[] memory symbols,
        uint16[] memory weightsBps
    ) {
        owner = msg.sender;
        agentOperator = initialOperator;
        policy = PolicyBounds({
            maxSingleWeightBps: 3500,
            driftThresholdBps: 250,
            dailyTurnoverCapBps: 1800,
            drawdownPauseBps: 500,
            nonUsOnly: true
        });
        _setTargetWeights(symbols, weightsBps);
    }

    function setOperator(address nextOperator) external onlyOwner {
        agentOperator = nextOperator;
    }

    function updatePolicy(
        uint16 maxSingleWeightBps,
        uint16 driftThresholdBps,
        uint16 dailyTurnoverCapBps,
        uint16 drawdownPauseBps
    ) external onlyOwner {
        policy = PolicyBounds({
            maxSingleWeightBps: maxSingleWeightBps,
            driftThresholdBps: driftThresholdBps,
            dailyTurnoverCapBps: dailyTurnoverCapBps,
            drawdownPauseBps: drawdownPauseBps,
            nonUsOnly: true
        });
        emit PolicyUpdated(maxSingleWeightBps, driftThresholdBps, dailyTurnoverCapBps, drawdownPauseBps);
    }

    function triggerCircuitBreaker(uint16 observedDrawdownBps) external onlyOperatorOrOwner {
        if (observedDrawdownBps < policy.drawdownPauseBps) revert Unauthorized();
        circuitBreakerPaused = true;
        emit CircuitBreakerTriggered(msg.sender, observedDrawdownBps);
    }

    function resetCircuitBreaker() external onlyOwner {
        circuitBreakerPaused = false;
        emit CircuitBreakerReset(msg.sender);
    }

    function proposeRebalance(
        bytes32 proposalId,
        bytes32 quoteDigest,
        bytes32 attestationDigest,
        uint16 maxObservedDriftBps,
        uint16 proposedTurnoverBps,
        bool callerNonUsConfirmed
    ) external onlyOperatorOrOwner nonReentrant {
        if (policy.nonUsOnly && !callerNonUsConfirmed) revert USJurisdictionProhibited();
        if (circuitBreakerPaused) revert CircuitBreakerActive();
        if (maxObservedDriftBps < policy.driftThresholdBps) {
            revert DriftBelowThreshold(maxObservedDriftBps, policy.driftThresholdBps);
        }
        if (proposedTurnoverBps > policy.dailyTurnoverCapBps) {
            revert TurnoverCapExceeded(proposedTurnoverBps, policy.dailyTurnoverCapBps);
        }

        proposals[proposalId] = RebalanceProposal({
            proposalId: proposalId,
            quoteDigest: quoteDigest,
            attestationDigest: attestationDigest,
            maxObservedDriftBps: maxObservedDriftBps,
            proposedTurnoverBps: proposedTurnoverBps,
            proposedAt: uint64(block.timestamp),
            executed: false
        });

        emit RebalanceProposed(proposalId, quoteDigest, maxObservedDriftBps, proposedTurnoverBps);
    }

    function executeRebalance(bytes32 proposalId, bool callerNonUsConfirmed)
        external
        onlyOperatorOrOwner
        nonReentrant
    {
        if (policy.nonUsOnly && !callerNonUsConfirmed) revert USJurisdictionProhibited();
        if (circuitBreakerPaused) revert CircuitBreakerActive();
        RebalanceProposal storage prop = proposals[proposalId];
        if (prop.proposedAt == 0 || prop.executed) revert AlreadyExecuted();
        prop.executed = true;
        emit RebalanceExecuted(proposalId, uint64(block.timestamp));
    }

    function _setTargetWeights(bytes32[] memory symbols, uint16[] memory weightsBps) internal {
        if (symbols.length == 0 || symbols.length != weightsBps.length) {
            revert WeightSumMismatch(0);
        }
        uint256 sum = 0;
        delete equitySymbols;
        for (uint256 i = 0; i < symbols.length; i++) {
            uint16 w = weightsBps[i];
            if (w > policy.maxSingleWeightBps) {
                revert SingleWeightExceeded(w, policy.maxSingleWeightBps);
            }
            sum += w;
            equitySymbols.push(symbols[i]);
            targetWeightBps[symbols[i]] = w;
        }
        if (sum != 10_000) revert WeightSumMismatch(sum);
    }
}
