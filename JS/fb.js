/*James Howson (400534637)
February 5th 2025
scripting for javascript game*/

/*global variable declaration:*/
var jumping = 0;
var score = 0;
var pipe = document.getElementById("pipe");
var hole = document.getElementById("hole");
var bird = document.getElementById("bird");
var introText = document.getElementById("introtext");
var scoreBoard = document.getElementById("scoreboard");
var prevScore = document.getElementById("prevscore");
const playButton = document.getElementById("play");
const startScreen = document.getElementById("start");
const gameStart = document.getElementById("game");
const introScreen = document.getElementById("intro");
const infoScreen = document.getElementById("info");
var currentScreen = ""
var nameVar = document.getElementById("namevar").addEventListener("input", function (event) {
    nameVar = this.value
});;
var ageVar = document.getElementById("agevar").addEventListener("input", function (event) {
    ageVar = this.value
});;
var introText = document.getElementById("introtext");
pipeColor = "";
var confirmButton = document.getElementById("confirmbutton");

/*function definitions:*/

/*screen visibility functions*/
/*shows only intro screen*/
function intro() {
    currentScreen = "start";
    startScreen.style.display = "none";
    gameStart.style.display = "none";
    introScreen.style.display = "flex";
    infoScreen.style.display = "none"
}

/*shows only game screen*/
function startGame() {
    currentScreen = "game";
    startScreen.style.display = "none";
    introScreen.style.display = "none";
    gameStart.style.display = "flex"
    infoScreen.style.display = "none"
    bird.style.top = "60px";
    score = 0;
    scoreBoard.innerHTML = score;
}

/*shows only menu screen*/
function stopGame() {
    currentScreen = "menu";
    startScreen.style.display = "flex";
    introScreen.style.display = "none";
    gameStart.style.display = "none"
    infoScreen.style.display = "none"
    if (score > 0) {
        prevScore.innerHTML = "You Scored " + score + ", " + nameVar;
    }
    if (score === 0){
        prevScore.innerHTML = ""
    }
}

/*shows only info screen*/
function info() {
    currentScreen = "info";
    startScreen.style.display = "none";
    introScreen.style.display = "none";
    gameStart.style.display = "none"
    infoScreen.style.display = "flex"
}


/*escape for menu, r for full reset to intro*/
window.addEventListener("keydown", function (key) {
    if (key.keyCode == 27) {
        if (currentScreen === "game" || currentScreen === "info") {
            stopGame();
        }
    }
    else if (key.keyCode == 82) {
        intro();
    }
});



/*checks if intro answers are correct format then game starts*/
function confirmAnswers() {
    const nameVal = document.getElementById("namevar").value.trim();
    const ageVal = parseInt(document.getElementById("agevar").value);

    if (nameVal !== "" && !isNaN(ageVal) && pipeColor !== "" && ageVal >= 12) {
        pipe.style.backgroundColor = pipeColor;
        stopGame();
    }
    else {
        introScreen.style.display = "flex";
        introText.innerHTML = "Invalid Input, please retry";
    }
}


/*color options*/
function setRed() {
    pipeColor = "red";
    confirmButton.style.backgroundColor = 'red';
}

function setOrange() {
    pipeColor = "orange";
    confirmButton.style.backgroundColor = 'orange';
}

function setYellow() {
    pipeColor = "yellow";
    confirmButton.style.backgroundColor = 'yellow';
}

function setGreen() {
    pipeColor = "lime";
    confirmButton.style.backgroundColor = 'lime';
}

function setBlue() {
    pipeColor = "blue";
    confirmButton.style.backgroundColor = 'blue';
}

function setPurple() {
    pipeColor = "purple";
    confirmButton.style.backgroundColor = 'purple';
}


/*updates score*/
function scoreboard() {
    score++;
    scoreBoard.innerHTML = score;
}


/*allows player to jump*/
function jump() {
    jumping = 1
    let jumpCount = 0;
    /*jump lasts 10ms adding 5px to bird x value*/
    let jumpInterval = setInterval(function () {
        let birdTop = parseInt(window.getComputedStyle(bird).getPropertyValue("top"));
        /*keeps player inside arena*/
        if ((birdTop > 6) && (jumpCount < 15)) {
            bird.style.top = (birdTop - 6) + "px";
        }
        if (jumpCount > 20) {
            clearInterval(jumpInterval);
            jumping = 0;
            jumpCount = 0;
        }
        jumpCount++;
    }, 10)
}

/*hole changes position randomly every iteration*/
hole.addEventListener("animationiteration", () => {
    let position = Math.random() * (500 - 150);
    hole.style.top = position + "px";
    /*every iteration of animation where player is still alive, add a point*/
    scoreboard();
});

/*loops every 10ms checking for jump input and collision*/
setInterval(function () {
    if (currentScreen !== "game") {
        return;
    }

    let birdTop = parseInt(window.getComputedStyle(bird).getPropertyValue("top"));

    /*apply gravity if not jumping*/
    if (jumping == 0) {
        bird.style.top = (birdTop + 3) + "px";
    }

    /*track pipe and hole position*/
    let pipeLeft = parseInt(window.getComputedStyle(pipe).getPropertyValue("left"));
    let holeTop = parseInt(window.getComputedStyle(hole).getPropertyValue("top"));

    /*Check if the bird is within the pipes width*/
    if (pipeLeft < 30 && pipeLeft > -30) {
        /*Check if the bird is not within the holes vertical bounds*/
        if (birdTop < holeTop || birdTop > holeTop + 150) {
            stopGame();
        }
    }

    /*bird hits the ground*/
    if (birdTop > 470) {
        stopGame();
    }
}, 10);

