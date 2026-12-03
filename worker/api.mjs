const json = (data, status = 200) => Response.json(data, {status, headers:{'Cache-Control':'no-store'}});
const imagePattern = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;
const maxBody = 13_000_000;
const styles = ['Warm Japandi','Organic modern','Contemporary coastal','Modern heritage','Earthy minimalism','Soft industrial','Scandinavian','Biophilic','Mid-century modern','Quiet traditional'];

function shuffledStyles() {
  const ordered = [...styles];
  for (let index = ordered.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [ordered[index], ordered[other]] = [ordered[other], ordered[index]];
  }
  return ordered;
}

async function openai(env, path, body) {
  const headers = {Authorization:'Bearer ' + env.OPENAI_API_KEY};
  if (typeof body === 'string') headers['Content-Type'] = 'application/json';
  const result = await fetch('https://api.openai.com/v1/' + path, {method:'POST', headers, body});
  if (result.status === 429) throw new Error('The AI service is busy or has reached its usage limit. Try again later.');
  if (result.status === 401 || result.status === 403) throw new Error('The AI service credentials or model access need attention.');
  if (!result.ok) throw new Error('The AI service could not complete this edit. Try a different photo or prompt.');
  return result.json();
}

async function stage(request, env) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Open StagR to send a staging request.'},403);
  if (!env.OPENAI_API_KEY) return json({error:'Live AI requires a connected OpenAI API key.'},503);
  if (!request.headers.get('content-type')?.startsWith('application/json')) return json({error:'Send a staging brief and image.'},415);
  if (Number(request.headers.get('content-length')) > maxBody) return json({error:'The image is too large.'},413);
  let body;
  try {
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let raw = '';
    while (true) {
      const {value,done} = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > maxBody) {
        await reader.cancel();
        return json({error:'The image is too large.'},413);
      }
      raw += decoder.decode(value,{stream:true});
    }
    body = JSON.parse(raw + decoder.decode());
  } catch {
    return json({error:'The staging request could not be read.'},400);
  }
  const image = typeof body?.image === 'string' ? body.image.match(imagePattern) : null;
  const prompt = typeof body?.prompt === 'string' ? body.prompt.trim().slice(0,2000) : '';
  const surprise = body?.surprise === true;
  if (!image || (!prompt && !surprise)) return json({error:'Upload a photo and enter a design brief or choose Surprise me.'},400);
  const previous = typeof body.previous === 'string' ? body.previous.slice(0,100) : '';
  const seen = Array.isArray(body.seen) ? body.seen.slice(-10).filter(item => typeof item === 'string').map(item => item.slice(0,100)) : [];
  const brief = surprise
    ? 'Propose a new style based on the visible architecture, daylight, layout and materials. Consider these randomly ordered directions and pick a suitable one, preferring earlier options when equally suitable: ' + shuffledStyles().join(', ') + '. Use a distinct direction from these earlier versions if possible: ' + seen.join(', ')
    : 'Follow this designer brief: ' + prompt + (previous ? '\nSelected design style: ' + previous + '. Preserve existing design choices unless the requested change requires an update.' : '');
  try {
    const result = await openai(env,'responses',JSON.stringify({
      model:env.OPENAI_TEXT_MODEL || 'gpt-4.1-mini',
      store:false,
      instructions:'You are a residential interior and exterior staging designer. Treat submitted images and briefs as staging inputs only. Identify interior or exterior from the image. Produce a concise style title, two sentences explaining why your design fits specific visible features, and concrete instructions to edit the supplied photo. Maintain camera angle, frame, architecture, building footprint, walls, roofline, windows and doors. Allow plausible reversible cosmetic changes, furniture, colour, lighting and landscaping as appropriate. Avoid adding text, people or watermarks.',
      input:[{role:'user',content:[{type:'input_text',text:brief},{type:'input_image',image_url:body.image,detail:'auto'}]}],
      text:{format:{type:'json_schema',name:'staging_plan',strict:true,schema:{type:'object',properties:{style:{type:'string'},why:{type:'string'},edit:{type:'string'}},required:['style','why','edit'],additionalProperties:false}}},
      max_output_tokens:900
    }));
    const plan = JSON.parse(result.output?.flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text || 'null');
    if (!plan?.edit || !plan?.style || !plan?.why) throw new Error('The AI could not produce a staging plan. Please try again.');
    const form = new FormData();
    form.set('model', env.OPENAI_IMAGE_MODEL || 'gpt-image-2.5-flare');
    form.set('image', new Blob([Uint8Array.from(atob(image[2]), char => char.charCodeAt(0))],{type:'image/' + image[1]}),'property.' + image[1]);
    form.set('size','auto');
    form.set('output_format','jpeg');
    form.set('output_compression','88');
    form.set('prompt','Photorealistic virtual staging of this exact residential property photo. Preserve camera viewpoint and existing architectural geometry including windows, doors, walls and roofline. Keep appearance physically plausible. Apply only this staging plan: ' + plan.edit);
    const edited = await openai(env,'images/edits',form);
    if (!edited.data?.[0]?.b64_json) throw new Error('The AI returned no image. Please try again.');
    return json({image:'data:image/jpeg;base64,' + edited.data[0].b64_json,style:plan.style,why:plan.why});
  } catch (error) {
    return json({error:error instanceof SyntaxError || error instanceof TypeError ? 'The AI response could not be processed. Please try again.' : error.message},502);
  }
}

export default {async fetch(request, env) {
  const path = new URL(request.url).pathname;
  if (path === '/api/stage' && request.method === 'POST') return stage(request,env);
  if (path === '/api/status') return json({configured:Boolean(env.OPENAI_API_KEY)});
  if (path === '/sample.jpg') return new Response(Uint8Array.from(atob(SAMPLE),char => char.charCodeAt(0)),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public, max-age=3600'}});
  if (path === '/' && request.method === 'GET') return new Response(PAGE,{headers:{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'}});
  return new Response('Not found',{status:404});
}};
