import { hsl } from 'd3-color';

const room = new WebsimSocket();

document.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');

    // UI Elements
    const scoreDisplay = document.getElementById('score-display');
    const scoreEl = document.getElementById('score');
    const levelDisplay = document.getElementById('level-display');
    const startMenu = document.getElementById('start-menu');
    const gameOverMenu = document.getElementById('game-over-menu');
    const finalScoreEl = document.getElementById('final-score');
    const restartBtn = document.getElementById('restart-btn');
    const difficultyBtns = document.querySelectorAll('.difficulty-btn');
    const replayBtn = document.getElementById('replay-btn');
    const replayContainer = document.getElementById('replay-container');
    const closeReplayBtn = document.getElementById('close-replay-btn');
    const submitScoreBtn = document.getElementById('submit-score-btn');
    const leaderboardBtn = document.getElementById('leaderboard-btn');
    const leaderboardView = document.getElementById('leaderboard-view');
    const closeLeaderboardBtn = document.getElementById('close-leaderboard-btn');
    const leaderboardList = document.getElementById('leaderboard-list');

    // CSS Color variables
    const computedStyles = getComputedStyle(document.documentElement);
    const colors = {
        secondary: computedStyles.getPropertyValue('--secondary-color'),
        success: computedStyles.getPropertyValue('--success-color'),
        fail: computedStyles.getPropertyValue('--fail-color')
    };

    // Canvas/Drawing state
    let devicePixelRatio = window.devicePixelRatio || 1;
    let size, radius, lineWidth;

    // Game state
    let gameState = 'start'; // 'start', 'playing', 'gameover'
    let score = 0;
    let angle = -Math.PI / 2; // Start at the top
    let direction = 1;
    let speed = 0;
    let targetStartAngle = 0;
    let targetSize = 0;
    let lastFrameTime = 0;
    let animationFrameId;
    let currentDifficulty = 'easy';
    let replayFrames = [];
    let replayConfig = {};
    let level = 1, tapsThisLevel, tapsForNextLevel;
    let currentColorHsl, targetColorHsl;
    let lastGameData = {};
    let rankedPlayersData = []; // To store leaderboard data with replays

    const difficulties = {
        easy: { speed: 1.2 * Math.PI, size: 0.4, trackWidthFactor: 0.12 }, 
        medium: { speed: 1.5 * Math.PI, size: 0.25, trackWidthFactor: 0.07 },
        hard: { speed: 1.8 * Math.PI, size: 0.15, trackWidthFactor: 0.035 }
    };

    // Color generation based on level
    function getHslStringForLevel(level) {
        const hue = ((level - 1) * 40) % 360;
        return `hsl(${hue}, 100%, 60%)`;
    }

    // Audio
    let audioCtx;
    let successSound, failSound, startSound;

    function resizeCanvas() {
        const containerSize = Math.min(canvas.parentElement.offsetWidth, canvas.parentElement.offsetHeight) * 0.9;
        canvas.style.width = `${containerSize}px`;
        canvas.style.height = `${containerSize}px`;

        size = containerSize * devicePixelRatio;
        canvas.width = size;
        canvas.height = size;
        
        radius = size * 0.4;
        lineWidth = size * difficulties[currentDifficulty].trackWidthFactor;
        // ctx.lineCap is now set in draw() for specific elements
        
        // Redraw if game is not active
        if (gameState !== 'playing') {
            draw();
        }
    }
    
    function initAudio() {
        if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            audioCtx = new AudioContext();

            const loadSound = (url) => {
                return fetch(url)
                    .then(response => response.arrayBuffer())
                    .then(buffer => audioCtx.decodeAudioData(buffer));
            };

            const createSoundPlayer = (buffer) => () => {
                if (audioCtx.state === 'suspended') audioCtx.resume();
                const source = audioCtx.createBufferSource();
                source.buffer = buffer;
                source.connect(audioCtx.destination);
                source.start(0);
            };

            Promise.all([
                loadSound('success.mp3'),
                loadSound('fail.mp3'),
                loadSound('start_sound.mp3')
            ]).then(([successBuffer, failBuffer, startBuffer]) => {
                successSound = createSoundPlayer(successBuffer);
                failSound = createSoundPlayer(failBuffer);
                startSound = createSoundPlayer(startBuffer);
            }).catch(e => console.error("Error loading audio:", e));
        }
    }

    function generateNewTarget() {
        targetStartAngle = Math.random() * Math.PI * 2;
    }

    function startGame(difficulty) {
        currentDifficulty = difficulty;
        resizeCanvas(); // Update track width for new difficulty

        initAudio(); // Initialize audio on first user interaction
        if (startSound) startSound();
        const settings = difficulties[difficulty];
        speed = settings.speed;
        targetSize = settings.size;

        score = 0;
        angle = -Math.PI / 2; // Reset to top
        direction = 1;
        scoreEl.textContent = score;

        level = 1;
        tapsThisLevel = 0;
        tapsForNextLevel = 1;
        levelDisplay.textContent = level;
        levelDisplay.classList.remove('hidden', 'level-out', 'level-in');
        
        currentColorHsl = hsl(getHslStringForLevel(1));
        targetColorHsl = hsl(getHslStringForLevel(1));
        
        // Stagger the animation slightly
        setTimeout(() => {
            levelDisplay.classList.add('level-in');
        }, 100);

        generateNewTarget();
        
        gameState = 'playing';
        startMenu.classList.add('hidden');
        gameOverMenu.classList.add('hidden');
        scoreDisplay.classList.remove('hidden');

        replayFrames = [];
        replayConfig = {
            difficulty: currentDifficulty,
            difficulties,
            colors,
        };

        lastFrameTime = performance.now();
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = requestAnimationFrame(gameLoop);
    }

    function gameOver() {
        if (failSound) failSound();
        gameState = 'gameover';
        finalScoreEl.textContent = score;
        scoreDisplay.classList.add('hidden');
        // Keep level display visible, remove any animation classes
        levelDisplay.classList.remove('level-in', 'level-out');
        submitScoreBtn.disabled = false;
        submitScoreBtn.textContent = 'Submit Score';

        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        
        // Add the final frame to the replay, ensuring level is included
        replayFrames.push({
            angle,
            targetStartAngle,
            targetSize,
            score,
            level, 
            targetColor: currentColorHsl.toString(),
            success: false,
            timestamp: performance.now(),
        });

        lastGameData = {
            score,
            level,
            difficulty: currentDifficulty,
            replayData: {
                frames: replayFrames,
                config: replayConfig,
            },
            timestamp: new Date().toISOString(),
        };

        // Show game over menu immediately, and hide level display after a delay
        gameOverMenu.classList.remove('hidden');
        setTimeout(() => {
            levelDisplay.classList.add('hidden');
        }, 3000);
    }

    function draw() {
        ctx.clearRect(0, 0, size, size);
        ctx.save();
        ctx.translate(size / 2, size / 2);

        // Draw track
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
        ctx.strokeStyle = colors.secondary;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'butt'; // Use flat ends for the track circle
        ctx.stroke();

        // Draw target zone only if size is positive
        if (targetSize > 0) {
            ctx.beginPath();
            ctx.arc(0, 0, radius, targetStartAngle, targetStartAngle + targetSize);
            ctx.strokeStyle = currentColorHsl.toString();
            ctx.lineWidth = lineWidth * 0.95; // Make target slightly thinner than track for a better look
            ctx.lineCap = 'round'; // Use round ends for the target zone
            ctx.stroke();
        }

        // Draw rotating line
        ctx.rotate(angle);
        ctx.beginPath();
        // Start the line from the inner edge of the track
        ctx.moveTo(radius - lineWidth / 2, 0);
        // End the line at the outer edge of the track
        ctx.lineTo(radius + lineWidth / 2, 0);
        ctx.strokeStyle = colors.fail;
        ctx.lineWidth = lineWidth / 2.5;
        ctx.lineCap = 'butt'; // Use flat ends for the rotating line
        ctx.stroke();
        
        ctx.restore();
    }

    function gameLoop(currentTime) {
        if (gameState !== 'playing') return;

        const deltaTime = (currentTime - lastFrameTime) / 1000; // time in seconds
        lastFrameTime = currentTime;

        // Smoothly interpolate color
        const lerpFactor = Math.min(deltaTime * 2.5, 1); // Adjust transition speed
        currentColorHsl.h += (targetColorHsl.h - currentColorHsl.h) * lerpFactor;
        currentColorHsl.s += (targetColorHsl.s - currentColorHsl.s) * lerpFactor;
        currentColorHsl.l += (targetColorHsl.l - currentColorHsl.l) * lerpFactor;
        currentColorHsl.opacity += (targetColorHsl.opacity - currentColorHsl.opacity) * lerpFactor;

        angle += speed * direction * deltaTime;
        
        replayFrames.push({
            angle,
            targetStartAngle,
            targetSize,
            score,
            level,
            targetColor: currentColorHsl.toString(),
            timestamp: currentTime,
        });

        draw();
        animationFrameId = requestAnimationFrame(gameLoop);
    }
    
    // This is the new, robust hit detection.
    function isAngleInArc(angleToCheck, arcStart, arcSize) {
        // Normalize all angles to be in the [0, 2*PI) range
        const twoPi = Math.PI * 2;
        const normAngle = (angleToCheck % twoPi + twoPi) % twoPi;
        const normArcStart = (arcStart % twoPi + twoPi) % twoPi;
        
        // Calculate the end of the arc
        const normArcEnd = (normArcStart + arcSize) % twoPi;

        if (normArcStart < normArcEnd) {
            // Standard case (arc doesn't cross the 0 line)
            return normAngle >= normArcStart && normAngle <= normArcEnd;
        } else {
            // Wrap-around case (e.g., starts at 350deg, ends at 20deg)
            return normAngle >= normArcStart || normAngle <= normArcEnd;
        }
    }

    function handleTap() {
        if (gameState !== 'playing') return;
        
        // This provides a generous tolerance based on the visual width of the line.
        const angleTolerance = Math.atan2(lineWidth / 2.5, radius);

        const inZone = isAngleInArc(angle, targetStartAngle - angleTolerance, targetSize + 2 * angleTolerance);

        if (inZone) {
            if (successSound) successSound();
            score++;
            scoreEl.textContent = score;
            
            tapsThisLevel++;
            if (tapsThisLevel >= tapsForNextLevel) {
                levelUp();
            }

            direction *= -1; // Reverse direction
            speed *= 1.04; // Slightly increase speed

            // Record successful tap
            const lastFrame = replayFrames[replayFrames.length - 1];
            if (lastFrame) {
                lastFrame.success = true;
                lastFrame.newTarget = {
                    start: targetStartAngle,
                    size: difficulties[currentDifficulty].size
                };
            }

            generateNewTarget();
        } else {
            gameOver();
        }
    }

    function levelUp() {
        targetColorHsl = hsl(getHslStringForLevel(level + 1));
        levelDisplay.classList.remove('level-in');
        levelDisplay.classList.add('level-out');

        const onOutAnimationEnd = () => {
            levelDisplay.removeEventListener('animationend', onOutAnimationEnd);

            level++;
            tapsThisLevel = 0;
            tapsForNextLevel = level;

            levelDisplay.textContent = level;
            levelDisplay.classList.remove('level-out');
            levelDisplay.classList.add('level-in');

            const onInAnimationEnd = () => {
                levelDisplay.removeEventListener('animationend', onInAnimationEnd);
                levelDisplay.classList.remove('level-in');
            };
            levelDisplay.addEventListener('animationend', onInAnimationEnd, { once: true });
        };
        levelDisplay.addEventListener('animationend', onOutAnimationEnd, { once: true });
    }

    difficultyBtns.forEach(btn => {
        btn.addEventListener('click', () => startGame(btn.dataset.difficulty));
    });

    restartBtn.addEventListener('click', () => {
        gameOverMenu.classList.add('hidden');
        levelDisplay.classList.add('hidden');
        startMenu.classList.remove('hidden');
        // Reset to a preview state based on the last played difficulty
        level = 1; // Reset level for color preview
        currentColorHsl = hsl(getHslStringForLevel(1));
        // currentDifficulty is already set from the last game
        targetSize = difficulties[currentDifficulty].size;
        targetStartAngle = Math.PI / 4;
        angle = -Math.PI / 2;
        resizeCanvas(); // This will call draw()
    });

    replayBtn.addEventListener('click', async () => {
        gameOverMenu.classList.add('hidden');
        replayContainer.classList.remove('hidden');
        
        // This logic is now part of the replayConfig creation in startGame
        // but we ensure it's up-to-date if needed.
        if (!replayConfig.currentUser) {
            try {
                const currentUser = await window.websim.getCurrentUser();
                replayConfig.currentUser = currentUser;
            } catch (error) {
                console.error("Could not get current user for replay:", error);
                replayConfig.currentUser = null;
            }
        }

        const event = new CustomEvent('showReplay', {
            detail: {
                frames: replayFrames,
                config: replayConfig
            }
        });
        window.dispatchEvent(event);
    });

    closeReplayBtn.addEventListener('click', () => {
        replayContainer.classList.add('hidden');
        // Check if we came from the leaderboard or game over screen
        if (!leaderboardView.classList.contains('hidden')) {
            leaderboardView.classList.remove('hidden');
        } else {
            gameOverMenu.classList.remove('hidden');
        }
        const event = new CustomEvent('hideReplay');
        window.dispatchEvent(event);
    });

    // Leaderboard Logic
    async function submitScore() {
        submitScoreBtn.disabled = true;
        submitScoreBtn.textContent = 'Submitting...';
        try {
            const currentUser = await window.websim.getCurrentUser();
            
            // Asynchronously get user records to avoid race conditions on load
            const userRecords = await new Promise(resolve => {
                const collection = room.collection('leaderboard_scores_v1').filter({ username: currentUser.username });
                let unsubscribe;

                const timeout = setTimeout(() => {
                    if (unsubscribe) unsubscribe();
                    resolve(collection.getList()); // Resolve with whatever we have after 2s
                }, 2000);

                unsubscribe = collection.subscribe(records => {
                    clearTimeout(timeout);
                    if (unsubscribe) unsubscribe(); // only resolve once
                    resolve(records);
                });
            });

            if (userRecords && userRecords.length > 0) {
                // User exists, update their record
                const userRecord = userRecords[0];
                const updatedScores = [...(userRecord.scores || []), lastGameData];
                await room.collection('leaderboard_scores_v1').update(userRecord.id, { scores: updatedScores });
            } else {
                // New user, create a record. Username is added automatically.
                await room.collection('leaderboard_scores_v1').create({
                    scores: [lastGameData]
                });
            }
            submitScoreBtn.textContent = 'Submitted!';
        } catch (error) {
            console.error("Error submitting score:", error);
            submitScoreBtn.textContent = 'Error!';
            setTimeout(() => {
                 submitScoreBtn.disabled = false;
                 submitScoreBtn.textContent = 'Submit Score';
            }, 2000);
        }
    }

    async function showLeaderboard() {
        startMenu.classList.add('hidden');
        leaderboardView.classList.remove('hidden');
        leaderboardList.innerHTML = '<p>Loading scores...</p>';
        rankedPlayersData = []; // Clear old data

        try {
             // Await the full list of scores
            const allRecords = await new Promise(resolve => {
                const collection = room.collection('leaderboard_scores_v1');
                let unsubscribe;
                
                const timeout = setTimeout(() => {
                    if (unsubscribe) unsubscribe();
                    resolve(collection.getList());
                }, 2500);

                unsubscribe = collection.subscribe(records => {
                    clearTimeout(timeout);
                    if (unsubscribe) unsubscribe();
                    resolve(records);
                });
            });


            if (!allRecords || allRecords.length === 0) {
                leaderboardList.innerHTML = '<p>No scores submitted yet. Be the first!</p>';
                return;
            }

            const rankedPlayers = allRecords.map(record => {
                if (!record.scores || record.scores.length === 0) return null;

                const bestGame = record.scores.reduce((best, current) => {
                    return (!best || current.score > best.score) ? current : best;
                }, null);
                
                return {
                    username: record.username,
                    highestScore: bestGame ? bestGame.score : 0,
                    gamesPlayed: record.scores.length,
                    bestGameData: bestGame,
                    allScores: record.scores.sort((a,b) => b.score - a.score), // Store all scores, sorted
                };
            }).filter(p => p && p.bestGameData)
              .sort((a, b) => b.highestScore - a.highestScore);
            
            rankedPlayersData = rankedPlayers; // Store for later access

            leaderboardList.innerHTML = rankedPlayers.map((player, index) => {
                const scoreListHtml = player.allScores.map((game, scoreIndex) => `
                    <div class="score-entry">
                        <div>
                            <span class="score-entry-score">Score: ${game.score}</span>
                            <small class="score-entry-date">${new Date(game.timestamp).toLocaleDateString()}</small>
                        </div>
                        <button class="watch-replay-btn" data-index="${index}" data-score-index="${scoreIndex}">Watch</button>
                    </div>
                `).join('');

                return `
                    <div class="leaderboard-entry-wrapper">
                        <div class="leaderboard-entry" data-index="${index}">
                            <div class="rank">${index + 1}</div>
                            <img class="avatar" src="https://images.websim.com/avatar/${player.username}" alt="${player.username}'s avatar">
                            <div class="user-info">
                                <div class="username">${player.username}</div>
                                <div class="games-played">${player.gamesPlayed} ${player.gamesPlayed === 1 ? 'game' : 'games'}</div>
                            </div>
                            <div class="score">${player.highestScore}</div>
                            <button class="watch-replay-btn" data-index="${index}">Watch Best</button>
                        </div>
                        <div class="score-list-container hidden">
                            ${scoreListHtml}
                        </div>
                    </div>`
                }).join('');

        } catch (error) {
            console.error("Error fetching leaderboard:", error);
            leaderboardList.innerHTML = '<p>Could not load leaderboard. Please try again later.</p>';
        }
    }

    function hideLeaderboard() {
        leaderboardView.classList.add('hidden');
        startMenu.classList.remove('hidden');
    }

    leaderboardList.addEventListener('click', async (e) => {
        const watchBtn = e.target.closest('.watch-replay-btn');
        const entry = e.target.closest('.leaderboard-entry');

        if (watchBtn) {
            e.stopPropagation(); // Prevent the entry from toggling when clicking a button
            const index = watchBtn.dataset.index;
            const scoreIndex = watchBtn.dataset.scoreIndex; // Undefined for "Watch Best"
            const playerData = rankedPlayersData[index];
            
            const gameData = scoreIndex !== undefined
                ? playerData.allScores[scoreIndex]
                : playerData.bestGameData;

            if (playerData && gameData && gameData.replayData) {
                const replayData = gameData.replayData;

                // Ensure the replay has the user info for display
                if (!replayData.config.currentUser) {
                     replayData.config.currentUser = {
                         username: playerData.username,
                         avatar_url: `https://images.websim.com/avatar/${playerData.username}`
                     };
                }

                leaderboardView.classList.add('hidden');
                replayContainer.classList.remove('hidden');

                const event = new CustomEvent('showReplay', {
                    detail: replayData
                });
                window.dispatchEvent(event);
            }
        } else if (entry) {
            // Toggle the score list
            const scoreList = entry.nextElementSibling;
            if (scoreList && scoreList.classList.contains('score-list-container')) {
                scoreList.classList.toggle('hidden');
                entry.classList.toggle('expanded');
            }
        }
    });

    submitScoreBtn.addEventListener('click', submitScore);
    leaderboardBtn.addEventListener('click', showLeaderboard);
    closeLeaderboardBtn.addEventListener('click', hideLeaderboard);

    const tapHandler = (e) => {
        // Prevent event from firing on UI buttons
        if (e.target.tagName !== 'BUTTON') {
            e.preventDefault();
            handleTap();
        }
    };

    // Use pointer events for better cross-device compatibility
    window.addEventListener('pointerdown', tapHandler);

    window.addEventListener('resize', resizeCanvas);

    // Initial setup
    level = 1; // Set for initial draw color
    currentColorHsl = hsl(getHslStringForLevel(1));
    currentDifficulty = 'easy'; // Set for initial draw
    resizeCanvas();
    // Show a preview of the target zone on the start screen
    targetSize = difficulties.easy.size;
    targetStartAngle = Math.PI / 4;
    draw(); // Draw initial state for start menu
});