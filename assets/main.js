(function(){
  var y=document.getElementById('yr'); if(y) y.textContent=new Date().getFullYear();
  if(location.search.indexOf('error=1')>-1){document.querySelectorAll('.err').forEach(function(e){e.classList.add('show')});}
  // country code: show flag + code, preselect from browser language
  document.querySelectorAll('.cc select').forEach(function(sel){
    var lab=sel.parentNode.querySelector('.cc-l');
    function upd(){var o=sel.options[sel.selectedIndex]; if(o&&lab) lab.textContent=o.getAttribute('data-l');}
    try{var reg=(navigator.language||'').split('-')[1]; if(reg){reg=reg.toUpperCase(); for(var i=0;i<sel.options.length;i++){if(sel.options[i].value.indexOf(reg+':')===0){sel.selectedIndex=i;break;}}}}catch(e){}
    sel.addEventListener('change',upd); upd();
  });
  // mobile menu
  var b=document.querySelector('.menu-btn'), m=document.getElementById('mnav');
  if(b&&m){b.addEventListener('click',function(){var o=m.classList.toggle('open');b.setAttribute('aria-expanded',o);b.setAttribute('aria-label',o?'Close menu':'Open menu');});
    document.addEventListener('keydown',function(e){if(e.key==='Escape'&&m.classList.contains('open')){m.classList.remove('open');b.setAttribute('aria-expanded','false');b.focus();}});}
  // reveal on scroll
  var els=document.querySelectorAll('.rv');
  if(!('IntersectionObserver' in window)){els.forEach(function(e){e.classList.add('in')});return;}
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target);}})},{rootMargin:'0px 0px -8% 0px'});
  els.forEach(function(e){io.observe(e)});
})();
