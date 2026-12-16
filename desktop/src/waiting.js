const error = new URLSearchParams(location.search).get("error");
if (error) {
  document.getElementById("state").textContent = "The local system stopped. It is being started again.";
  const pre = document.getElementById("error");
  pre.textContent = error;
  pre.hidden = false;
}
