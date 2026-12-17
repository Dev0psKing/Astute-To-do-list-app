/* Public guest link page (Gate 4). Vanilla JS, no build step required. */
(function () {
  "use strict";

  var root = document.getElementById("guest-app");
  if (!root) return;
  var token = root.getAttribute("data-token") || "";
  var apiBase = "/api/guest/" + encodeURIComponent(token);

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        if (key === "text") node.textContent = attrs[key];
        else if (key === "className") node.className = attrs[key];
        else if (key.indexOf("on") === 0 && typeof attrs[key] === "function") {
          node.addEventListener(key.slice(2), attrs[key]);
        } else if (attrs[key] !== null && attrs[key] !== undefined) {
          node.setAttribute(key, attrs[key]);
        }
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined) return;
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    });
    return node;
  }

  function apiFetch(url, options) {
    options = options || {};
    options.credentials = "same-origin";
    options.headers = options.headers || {};
    if (options.body) options.headers["Content-Type"] = "application/json";
    return fetch(url, options).then(function (response) {
      return response
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (response.status === 401 && data.password_required) {
            window.location.reload();
            throw new Error("Password required");
          }
          if (!response.ok) {
            throw new Error(data.error || "Request failed (" + response.status + ")");
          }
          return data;
        });
    });
  }

  function formatDate(iso) {
    if (!iso) return "";
    try {
      return new Date(iso + "T00:00:00").toLocaleDateString();
    } catch (e) {
      return iso;
    }
  }

  function showMessage(message, isError) {
    var existing = root.querySelector(".guest-message");
    if (existing) existing.remove();
    if (!message) return;
    var node = el("div", {
      className: "notice " + (isError ? "notice-error" : "notice-success"),
      role: isError ? "alert" : "status",
      text: message,
    });
    node.classList.add("guest-message");
    root.insertBefore(node, root.firstChild);
  }

  function renderComments(container, item, canComment, payload) {
    container.textContent = "";
    container.appendChild(el("p", { className: "field-hint", text: "Loading comments…" }));
    apiFetch(apiBase + "/items/" + encodeURIComponent(item.id) + "/comments/")
      .then(function (data) {
        container.textContent = "";
        var list = el("ul", { className: "guest-comments" });
        if (!data.comments.length) {
          list.appendChild(el("li", { className: "field-hint", text: "No comments yet." }));
        }
        data.comments.forEach(function (comment) {
          list.appendChild(
            el("li", {}, [
              el("strong", { text: comment.author_name + ": " }),
              el("span", { text: comment.body }),
            ])
          );
        });
        container.appendChild(list);
        if (canComment) {
          var input = el("textarea", {
            className: "field-control",
            rows: "2",
            "aria-label": "Add a comment on " + item.text,
            placeholder: "Write a comment…",
          });
          var form = el("form", { className: "guest-comment-form" }, [
            input,
            el("button", { className: "btn btn-primary btn-sm", type: "submit", text: "Comment" }),
          ]);
          form.addEventListener("submit", function (event) {
            event.preventDefault();
            var body = input.value.trim();
            if (!body) return;
            apiFetch(apiBase + "/items/" + encodeURIComponent(item.id) + "/comments/", {
              method: "POST",
              body: JSON.stringify({ body: body }),
            })
              .then(function () {
                input.value = "";
                renderComments(container, item, canComment, payload);
              })
              .catch(function (error) {
                showMessage(error.message, true);
              });
          });
          container.appendChild(form);
        }
      })
      .catch(function (error) {
        container.textContent = "";
        container.appendChild(el("p", { className: "field-hint", role: "alert", text: error.message }));
      });
  }

  function renderItem(item, payload) {
    var actions = [];
    if (payload.can_edit) {
      var checkbox = el("input", {
        type: "checkbox",
        "aria-label": (item.is_done ? "Reopen " : "Complete ") + item.text,
      });
      checkbox.checked = Boolean(item.is_done);
      checkbox.addEventListener("change", function () {
        apiFetch(apiBase + "/items/" + encodeURIComponent(item.id) + "/", {
          method: "PATCH",
          body: JSON.stringify({ is_done: checkbox.checked }),
        })
          .then(load)
          .catch(function (error) {
            checkbox.checked = !checkbox.checked;
            showMessage(error.message, true);
          });
      });
      actions.push(checkbox);
    }
    actions.push(el("span", { className: "guest-item-text" + (item.is_done ? " done" : ""), text: item.text }));
    if (item.due_date) {
      actions.push(el("span", { className: "guest-due", text: formatDate(item.due_date) }));
    }
    if (item.labels && item.labels.length) {
      var chips = el("span", { className: "guest-labels" });
      item.labels.forEach(function (label) {
        chips.appendChild(el("span", { className: "label-chip", text: label.name }));
      });
      actions.push(chips);
    }
    var commentsWrap = el("div", { className: "guest-comments-wrap" });
    var commentsBtn = el("button", {
      type: "button",
      className: "btn-text btn-sm guest-comments-btn",
      text: "Comments",
      "aria-expanded": "false",
    });
    commentsBtn.addEventListener("click", function () {
      var open = commentsBtn.getAttribute("aria-expanded") === "true";
      commentsBtn.setAttribute("aria-expanded", String(!open));
      commentsWrap.hidden = open;
      if (!open) renderComments(commentsWrap, item, payload.can_edit, payload);
    });
    actions.push(commentsBtn);
    var li = el("li", { className: "guest-item" }, actions);
    var wrapper = el("div", { className: "guest-item-wrap" }, [li, commentsWrap]);
    commentsWrap.hidden = true;
    (item.subtasks || []).forEach(function (child) {
      wrapper.appendChild(el("div", { className: "guest-subtask" }, [renderItem(child, payload)]));
    });
    return wrapper;
  }

  function load() {
    return apiFetch(apiBase)
      .then(function (payload) {
        render(payload);
      })
      .catch(function (error) {
        root.textContent = "";
        root.appendChild(el("div", { className: "notice notice-error", role: "alert", text: error.message }));
      });
  }

  function render(payload) {
    root.textContent = "";
    root.appendChild(
      el("p", {
        className: "field-hint",
        text:
          payload.board.name +
          " · " +
          (payload.can_edit ? "Can edit" : "View only"),
      })
    );
    (payload.lists || []).forEach(function (list) {
      var section = el("section", { className: "guest-list", "aria-label": list.title });
      section.appendChild(el("h2", { text: list.title }));
      var ul = el("ul", { className: "guest-items" });
      if (!list.items.length) {
        ul.appendChild(el("li", { className: "field-hint", text: "No cards yet." }));
      }
      list.items.forEach(function (item) {
        ul.appendChild(renderItem(item, payload));
      });
      section.appendChild(ul);
      if (payload.can_edit) {
        var input = el("input", {
          className: "field-control",
          maxlength: "500",
          placeholder: "Add a card to " + list.title,
          "aria-label": "New card in " + list.title,
          required: "required",
        });
        var dateInput = el("input", {
          className: "field-control guest-date-input",
          type: "date",
          "aria-label": "Due date for new card in " + list.title,
        });
        var form = el("form", { className: "guest-add-form" }, [
          input,
          dateInput,
          el("button", { className: "btn btn-primary btn-sm", type: "submit", text: "Add card" }),
        ]);
        form.addEventListener("submit", function (event) {
          event.preventDefault();
          var text = input.value.trim();
          if (!text) return;
          var body = { text: text };
          if (dateInput.value) body.due_date = dateInput.value;
          apiFetch(apiBase + "/items/", {
            method: "POST",
            body: JSON.stringify(body),
          })
            .then(function () {
              showMessage("Card added.", false);
              return load();
            })
            .catch(function (error) {
              showMessage(error.message, true);
            });
        });
        section.appendChild(form);
      }
      root.appendChild(section);
    });
  }

  load();
})();
