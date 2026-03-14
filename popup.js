// Show the train list initially when the popup loads
document.addEventListener("DOMContentLoaded", async () => {
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (tab) {
    chrome.scripting.executeScript(
      {
        target: { tabId: tab.id },
        function: extractTrainList,
      },
      (results) => {
        if (chrome.runtime.lastError) {
          console.error(chrome.runtime.lastError.message);
          return;
        }

        if (results && results[0] && results[0].result) {
          let trainList = results[0].result;
          displayTrainList(trainList);
        }
      }
    );
  }
});

// Function to extract available trains from the webpage
function extractTrainList() {
  let trains = [];
  document.querySelectorAll(".single-trip-wrapper").forEach((train, index) => {
    let trainName =
      train.querySelector("h2")?.innerText.trim() || `Train ${index + 1}`;
    let bookNowButton = train.querySelector(".book-now-btn");
    if (bookNowButton) {
      trains.push({ name: trainName, index });
    }
  });
  return trains;
}

// Function to display train options in the popup
function displayTrainList(trains) {
  let trainListContainer = document.getElementById("trainList");
  trainListContainer.innerHTML = "";

  if (trains.length === 0) {
    trainListContainer.innerHTML = "<p>No trains available.</p>";
    return;
  }

  trains.forEach((train) => {
    let radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "trainSelect";
    radio.value = train.index;
    if (train.index === 0) radio.checked = true;

    let label = document.createElement("label");
    label.appendChild(radio);
    label.appendChild(document.createTextNode(` ${train.name}`));

    trainListContainer.appendChild(label);
    trainListContainer.appendChild(document.createElement("br"));
  });
}

// Handle booking tickets when button is clicked
document.getElementById("bookTickets").addEventListener("click", async () => {
  let ticketCount =
    parseInt(document.getElementById("ticketCount").value, 10) || 4;
  let selectedTrain = document.querySelector(
    'input[name="trainSelect"]:checked'
  );

  if (!selectedTrain) {
    alert("Please select a train first.");
    return;
  }

  let selectedTrainIndex = parseInt(selectedTrain.value, 10);
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  if (tab) {
    let now = new Date();
    let targetTime = new Date();
    targetTime.setHours(8, 0, 0, 0);

    let timeDiff = targetTime - now;

    if (timeDiff > 0) {
      setTimeout(() => {
        chrome.scripting.executeScript({
          target: { tabId: tab.id },
          function: bookTickets,
          args: [ticketCount, selectedTrainIndex],
        });
      }, timeDiff);
    } else {
      chrome.scripting.executeScript({
        target: { tabId: tab.id },
        function: bookTickets,
        args: [ticketCount, selectedTrainIndex],
      });
    }
  }
});

function bookTickets(ticketCount, trainIndex) {
  let bookedSeats = 0;
  const preferredSeats = ["GA-45", "GA-46", "GA-47", "GA-48"];

  const waitForElement = (selector, timeout = 10000) => {
    return new Promise((resolve, reject) => {
      const observer = new MutationObserver(() => {
        let element = document.querySelector(selector);
        if (element) {
          observer.disconnect();
          resolve(element);
        }
      });

      observer.observe(document.body, { childList: true, subtree: true });

      setTimeout(() => {
        observer.disconnect();
        reject(new Error(`Timeout waiting for element: ${selector}`));
      }, timeout);

      let element = document.querySelector(selector);
      if (element) {
        observer.disconnect();
        resolve(element);
      }
    });
  };

  // Wait until the clicked seat gets seat-selected class
  const waitForSeatSelected = (seatButton, timeout = 5000) => {
    return new Promise((resolve) => {
      if (seatButton.classList.contains("seat-selected")) {
        resolve();
        return;
      }

      const observer = new MutationObserver(() => {
        if (seatButton.classList.contains("seat-selected")) {
          observer.disconnect();
          resolve();
        }
      });

      observer.observe(seatButton, {
        attributes: true,
        attributeFilter: ["class"],
      });

      // Fallback timeout
      setTimeout(() => {
        observer.disconnect();
        resolve();
      }, timeout);
    });
  };

  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  (async () => {
    try {
      let trainElements = document.querySelectorAll(".single-trip-wrapper");
      let selectedTrain = trainElements[trainIndex];

      if (!selectedTrain) {
        console.error("Selected train not found.");
        return;
      }

      let bookNowButton = selectedTrain.querySelector(
        ".selected-seat-type .book-now-btn"
      );
      if (!bookNowButton) {
        console.error("Book Now button not found.");
        return;
      }

      bookNowButton.click();

      let seatBookingBtn = await waitForElement(
        ".selected-seat-type button",
        10000
      );
      seatBookingBtn.click();

      let selectBogie = await waitForElement("#select-bogie", 10000);
      let bogies = Array.from(selectBogie.options);

      bogies.sort((a, b) => {
        const matchA = a.innerText.match(/(\d+)\s*Seat\(s\)/);
        const matchB = b.innerText.match(/(\d+)\s*Seat\(s\)/);
        return (
          (matchB ? parseInt(matchB[1]) : 0) -
          (matchA ? parseInt(matchA[1]) : 0)
        );
      });

      for (const bogie of bogies) {
        if (bookedSeats >= ticketCount) break;

        selectBogie.value = bogie.value;
        selectBogie.dispatchEvent(new Event("change", { bubbles: true }));

        await delay(300);

        // Preferred seat booking
        for (const preferredSeat of preferredSeats) {
          if (bookedSeats >= ticketCount) break;

          let preferredSeatButton = document.querySelector(
            `.btn-seat.seat-available[title="${preferredSeat}"]`
          );

          if (
            preferredSeatButton &&
            !preferredSeatButton.classList.contains("seat-selected")
          ) {
            preferredSeatButton.click();
            await waitForSeatSelected(preferredSeatButton);
            bookedSeats++;
            console.log(
              `Booked preferred seat: ${preferredSeat}. Total: ${bookedSeats}`
            );
          }
        }

        // Other seat booking - wait for seat-selected before clicking next
        while (bookedSeats < ticketCount) {
          let availableSeats = Array.from(
            document.querySelectorAll(".btn-seat.seat-available")
          )
            .filter((button) => !button.classList.contains("seat-selected"))
            .filter((button) => !preferredSeats.includes(button.title))
            .reverse();

          if (availableSeats.length === 0) break;

          let seatToBook = availableSeats[0];
          seatToBook.click();
          await waitForSeatSelected(seatToBook);
          bookedSeats++;
          console.log(
            `Booked seat: ${seatToBook.title}. Total: ${bookedSeats}`
          );
        }
      }

      if (bookedSeats < ticketCount) {
        console.log(
          `Could not book all tickets. Needed: ${ticketCount}, Booked: ${bookedSeats}`
        );
      } else {
        console.log(`Successfully booked ${bookedSeats} tickets!`);
      }
    } catch (error) {
      console.error("Error in booking process:", error);
    }
  })();
}
