document.addEventListener('DOMContentLoaded', function () {
  var pres = document.querySelectorAll('pre');
  pres.forEach(function (pre) {
    var code = pre.querySelector('code');
    if (!code) return;

    var container = pre.closest('.highlighter-rouge') || pre.parentElement;
    if (!container || container.classList.contains('code-block-wrapper')) {
      var wrapper = document.createElement('div');
      wrapper.className = 'code-block-wrapper';
      pre.parentNode.insertBefore(wrapper, pre);
      wrapper.appendChild(pre);
      container = wrapper;
    } else {
      container.classList.add('code-block-wrapper');
    }

    if (container.querySelector('.copy-code-btn')) return;

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'copy-code-btn';
    btn.textContent = '复制';
    btn.setAttribute('aria-label', '复制代码');

    btn.addEventListener('click', function () {
      var text = code.innerText;
      copyText(text).then(function () {
        btn.textContent = '已复制 ✓';
        btn.classList.add('copied');
        clearTimeout(btn._timer);
        btn._timer = setTimeout(function () {
          btn.textContent = '复制';
          btn.classList.remove('copied');
        }, 1800);
      });
    });

    container.appendChild(btn);
  });

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      try {
        document.execCommand('copy');
        resolve();
      } catch (err) {
        reject(err);
      } finally {
        document.body.removeChild(textarea);
      }
    });
  }
});
